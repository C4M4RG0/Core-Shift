import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, Trash2 } from 'lucide-react';
import type {
  CleanupCategoryId,
  CleanupExecuteReport,
  CleanupExecutionPlanPreview,
  CleanupScanReport
} from '@shared/types/management';
import type { DuplicateScanProgress } from '@shared/types/duplicates';
import {
  Button,
  Checkbox,
  EmptyState,
  List,
  ListRow,
  Panel,
  Tabs,
  Toast,
  type TabItem
} from '@renderer/components/ui';
import { pluralPt } from '@shared/lib/plural-pt';
import { formatBytes } from '@renderer/lib/format';
import type { CleanupTabId } from '@renderer/lib/navigation';
import { useAppStore } from '@renderer/stores/useAppStore';
import { DeepCleanPreviewTab } from '@renderer/components/DeepCleanPreviewTab';
import { StorageAnalyzerTab } from '@renderer/components/StorageAnalyzerTab';
import { DuplicatesTab } from '@renderer/components/duplicates/DuplicatesTab';

function isDuplicatesSearching(progress: DuplicateScanProgress | null): boolean {
  return Boolean(
    progress && (progress.phase === 'enumerating' || progress.phase === 'grouping' || progress.phase === 'hashing')
  );
}

export function CleanupPage({ initialTab }: { initialTab?: CleanupTabId } = {}) {
  const storeTab = useAppStore((s) => s.cleanupTab);
  const setStoreTab = useAppStore((s) => s.setCleanupTab);
  const cleanupTab = initialTab ?? storeTab;
  const setCleanupTab = setStoreTab;
  const [duplicatesSearching, setDuplicatesSearching] = useState(false);
  const [scan, setScan] = useState<CleanupScanReport | null>(null);
  const [selected, setSelected] = useState<Set<CleanupCategoryId>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [preparingPlan, setPreparingPlan] = useState(false);
  const [preparedPlan, setPreparedPlan] = useState<CleanupExecutionPlanPreview | null>(null);
  const [executing, setExecuting] = useState(false);
  const [execReport, setExecReport] = useState<CleanupExecuteReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runScan = async () => {
    setScanning(true);
    setError(null);
    setPreparedPlan(null);
    try {
      const rep = await window.coreshift.management.scanCleanup();
      setScan(rep);
    } catch {
      setError('Não foi possível analisar os diretórios temporários. Tente analisar novamente.');
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    void runScan();
  }, []);

  useEffect(() => {
    const api = window.coreshift.duplicates;
    if (!api) return;
    void api
      .status?.()
      .then((st) => setDuplicatesSearching(isDuplicatesSearching(st)))
      .catch(() => {});
    if (!api.onProgress) return;
    return api.onProgress((st) => {
      setDuplicatesSearching(isDuplicatesSearching(st));
    });
  }, []);

  const cleanupTabs = useMemo<readonly TabItem<CleanupTabId>[]>(
    () => [
      { id: 'assisted', label: 'Limpeza assistida' },
      { id: 'deep-preview', label: 'Deep Clean (Rápida / Profunda / Personalizada)' },
      { id: 'storage-analysis', label: 'Análise de armazenamento' },
      {
        id: 'duplicates',
        label: duplicatesSearching ? 'Arquivos duplicados (buscando…)' : 'Arquivos duplicados'
      }
    ],
    [duplicatesSearching]
  );

  const toggle = (id: CleanupCategoryId) => {
    setPreparedPlan(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedBytes = (scan?.categories ?? [])
    .filter((c) => selected.has(c.id))
    .reduce((acc, c) => acc + c.reclaimableBytes, 0);

  const handlePreparePlan = async () => {
    if (selected.size === 0 || !scan) return;
    setPreparingPlan(true);
    setError(null);
    try {
      const plan = await window.coreshift.management.prepareCleanupPlan({
        scanId: scan.scanId,
        categories: Array.from(selected)
      });
      setPreparedPlan(plan);
    } catch {
      setError('Não foi possível congelar a prévia do plano de limpeza. Analise novamente e tente outra vez.');
    } finally {
      setPreparingPlan(false);
    }
  };

  const handleExecute = async () => {
    if (!preparedPlan) return;
    setExecuting(true);
    setError(null);
    try {
      const rep = await window.coreshift.management.executeCleanupPlan(preparedPlan.planId);
      setExecReport(rep);
      setPreparedPlan(null);
      setSelected(new Set());
      await runScan();
    } catch {
      setError('Não foi possível concluir a limpeza do plano preparado. Tente novamente.');
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div className="flex flex-col gap-[var(--space-tabs-to-content)]">
      <Tabs
        ariaLabel="Modos de Limpeza"
        items={cleanupTabs}
        activeId={cleanupTab}
        onChange={setCleanupTab}
      />

      {cleanupTab === 'deep-preview' ? (
        <DeepCleanPreviewTab />
      ) : cleanupTab === 'storage-analysis' ? (
        <StorageAnalyzerTab />
      ) : cleanupTab === 'duplicates' ? (
        <DuplicatesTab />
      ) : (
        <>
          <Panel
            title="Limpeza assistida segura"
            description="Apenas temporários e caches seguros do usuário. Documentos pessoais, saves de jogos e credenciais nunca são excluídos."
            actions={
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={scanning}
                  icon={<RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />}
                  onClick={() => void runScan()}
                >
                  {scanning ? 'Analisando…' : 'Analisar novamente'}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  loading={preparingPlan}
                  disabled={selected.size === 0 || executing || !scan}
                  disabledReason={selected.size === 0 ? 'Selecione ao menos uma categoria elegível' : undefined}
                  icon={<Trash2 className="w-3.5 h-3.5" />}
                  onClick={() => void handlePreparePlan()}
                >
                  {preparingPlan ? 'Congelando prévia…' : `Limpar selecionados (${formatBytes(selectedBytes)})`}
                </Button>
              </div>
            }
          />

          {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}
          {execReport && (
            <Toast
              tone="safe"
              message={`Limpeza concluída: ${pluralPt(execReport.deletedFiles, 'item removido', 'itens removidos')} (${formatBytes(
                execReport.reclaimedBytes
              )} recuperados); ${execReport.skippedFiles} em uso ou ignorados.`}
              onDismiss={() => setExecReport(null)}
            />
          )}

          {preparedPlan && (
            <Panel className="border-[var(--warn)] space-y-2.5 text-[12.5px]">
              <div className="font-semibold text-[var(--warn)] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                Confirmar exclusão permanente do plano imutável ({pluralPt(preparedPlan.fileCount, 'arquivo', 'arquivos')} ·{' '}
                {formatBytes(preparedPlan.totalBytes)})
              </div>
              <p className="text-[var(--text-secondary)]">
                Apenas os {pluralPt(preparedPlan.fileCount, 'arquivo', 'arquivos')} efetivamente identificados na prévia das{' '}
                {pluralPt(preparedPlan.categories.length, 'categoria selecionada', 'categorias selecionadas')} serão removidos após revalidação de
                identidade, volume e caminho. Pastas só são removidas se estiverem comprovadamente vazias; arquivos
                novos, alterados, bloqueados ou atrás de junções/links permanecem intactos.
              </p>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="danger"
                  loading={executing}
                  onClick={() => void handleExecute()}
                >
                  {executing ? 'Limpando…' : 'Confirmar exclusão'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={executing}
                  onClick={() => setPreparedPlan(null)}
                >
                  Cancelar
                </Button>
              </div>
            </Panel>
          )}

          <Panel padded={false}>
            {(scan?.categories ?? []).length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={<Trash2 className="w-5 h-5" />}
                  title={scanning ? 'Analisando arquivos temporários…' : 'Nenhuma categoria analisada'}
                  description="Execute uma nova análise para listar arquivos temporários e caches elegíveis."
                  actionLabel={scanning ? undefined : 'Analisar novamente'}
                  onAction={scanning ? undefined : () => void runScan()}
                />
              </div>
            ) : (
              <List ariaLabel="Categorias de limpeza assistida" className="border-0">
                {(scan?.categories ?? []).map((cat) => {
                  const isSel = selected.has(cat.id);
                  return (
                    <ListRow key={cat.id} selected={isSel} className="flex-col items-stretch gap-2.5 py-3.5 px-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0 flex-1 space-y-1">
                          <Checkbox
                            label={cat.name}
                            description={cat.description}
                            checked={isSel}
                            disabled={!cat.accessible || cat.fileCount === 0}
                            onChange={() => toggle(cat.id)}
                          />
                          <div className="pl-6 space-y-0.5 text-[11px]">
                            <div className="text-[var(--text-muted)] mono-num selectable">
                              Localização: {cat.location}
                            </div>
                            <div className="text-[var(--warn)]">Riscos: {cat.risk}</div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="mono-num font-semibold text-[14px] text-[var(--text-primary)]">
                            {formatBytes(cat.reclaimableBytes)}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] mono-num">
                            {pluralPt(cat.fileCount, 'arquivo', 'arquivos')}
                          </div>
                        </div>
                      </div>

                      {cat.sampleFiles.length > 0 && (
                        <div className="pl-6 pt-2 border-t border-[var(--border-subtle)] space-y-1">
                          <div className="text-[11px] text-[var(--text-muted)]">
                            Amostra de arquivos identificados:
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-1 text-[11px] font-mono text-[var(--text-secondary)]">
                            {cat.sampleFiles.slice(0, 6).map((f, idx) => (
                              <div key={idx} className="truncate" title={f.path}>
                                {f.name} ({formatBytes(f.sizeBytes)})
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </ListRow>
                  );
                })}
              </List>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
