import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  Play,
  ScanSearch,
  ShieldCheck,
  Sliders,
  XCircle
} from 'lucide-react';
import { formatCountSummaryPt, pluralPt } from '@shared/lib/plural-pt';
import type { ApplyExecutionReport, OptimizationProfile } from '@shared/types/backup';
import type { OptimizationCategory, RiskLevel } from '@shared/types/optimization';
import {
  formatApplyItemProblemPt,
  formatApplyPanelHeading,
  resolveApplyPanelTone,
  resolveSimulationItemBadgeState,
  shouldShowRestartExplorerButton
} from '@renderer/lib/optimization-report';
import {
  Button,
  ChangeNote,
  Checkbox,
  EmptyState,
  List,
  ListRow,
  Panel,
  RiskMeter,
  Select,
  StateBadge,
  TextField,
  Toast
} from '@renderer/components/ui';
import { useAppStore } from '@renderer/stores/useAppStore';

const CATEGORY_LABELS: Record<OptimizationCategory, string> = {
  visual: 'Visual',
  privacy: 'Privacidade',
  suggestions: 'Sugestões',
  gaming: 'Gaming',
  search: 'Pesquisa',
  background: 'Segundo plano',
  power: 'Energia',
  network: 'Rede',
  system: 'Sistema'
};

const RISK_LABELS: Record<RiskLevel, string> = {
  safe: 'Segura',
  moderate: 'Moderada',
  advanced: 'Avançada',
  experimental: 'Experimental'
};

const RESTART_LABELS = {
  none: 'Não requer reinicialização',
  explorer: 'Reiniciar Explorer',
  logoff: 'Encerrar sessão',
  reboot: 'Reiniciar PC'
} as const;

interface OptimizationsPageProps {
  defaultCategories?: OptimizationCategory[];
  titleOverride?: string;
}

export function OptimizationsPage({ defaultCategories, titleOverride }: OptimizationsPageProps = {}) {
  const optimizations = useAppStore((s) => s.optimizations);
  const detections = useAppStore((s) => s.detections);
  const detecting = useAppStore((s) => s.detecting);
  const simulationPlan = useAppStore((s) => s.simulationPlan);
  const simulating = useAppStore((s) => s.simulating);
  const detectOptimizations = useAppStore((s) => s.detectOptimizations);
  const simulateOptimizations = useAppStore((s) => s.simulateOptimizations);
  const clearSimulation = useAppStore((s) => s.clearSimulation);
  const setRoute = useAppStore((s) => s.setRoute);

  const [profiles, setProfiles] = useState<OptimizationProfile[]>([]);
  const [activeProfile, setActiveProfile] = useState<string>('custom');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [riskFilter, setRiskFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [simError, setSimError] = useState<string | null>(null);
  const [confirmingApply, setConfirmingApply] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyReport, setApplyReport] = useState<ApplyExecutionReport | null>(null);
  const [restartingExplorer, setRestartingExplorer] = useState(false);
  const [explorerMsg, setExplorerMsg] = useState<string | null>(null);

  useEffect(() => {
    void window.coreshift.optimizations.profiles().then(setProfiles).catch(() => {});
  }, []);

  useEffect(() => {
    if (Object.keys(detections).length === 0 && optimizations.length > 0 && !detecting) {
      void detectOptimizations();
    }
  }, [optimizations.length]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return optimizations.filter((opt) => {
      if (defaultCategories && defaultCategories.length > 0 && !defaultCategories.includes(opt.category)) {
        return false;
      }
      if (categoryFilter !== 'all' && opt.category !== categoryFilter) return false;
      if (riskFilter !== 'all' && opt.risk !== riskFilter) return false;
      if (
        q &&
        !opt.name.toLowerCase().includes(q) &&
        !opt.description.toLowerCase().includes(q) &&
        !opt.id.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [optimizations, defaultCategories, categoryFilter, riskFilter, search]);

  const isOptimizationSelectable = (id: string) => {
    const opt = optimizations.find((o) => o.id === id);
    if (!opt || opt.detectOnly) return false;
    return detections[id]?.state !== 'applied';
  };

  const toggleSelect = (id: string) => {
    if (!isOptimizationSelectable(id)) return;
    setActiveProfile('custom');
    setConfirmingApply(false);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectProfile = async (profile: OptimizationProfile) => {
    setActiveProfile(profile.id);
    setConfirmingApply(false);
    setApplyReport(null);
    if (profile.id === 'custom') {
      return;
    }
    const eligibleIds = profile.optimizationIds.filter((id) => isOptimizationSelectable(id));
    const next = new Set(eligibleIds);
    setSelected(next);
    if (eligibleIds.length > 0) {
      setSimError(null);
      try {
        await simulateOptimizations(eligibleIds);
      } catch {
        setSimError('Não foi possível simular o perfil selecionado. Tente detectar o estado novamente.');
      }
    } else {
      clearSimulation();
    }
  };

  const selectAllFiltered = () => {
    setActiveProfile('custom');
    setSelected(
      new Set(
        filtered
          .filter((o) => !o.detectOnly && detections[o.id]?.state !== 'applied')
          .map((o) => o.id)
      )
    );
  };

  const handleSimulate = async () => {
    if (selected.size === 0) return;
    setSimError(null);
    setConfirmingApply(false);
    setApplyReport(null);
    try {
      await simulateOptimizations(Array.from(selected));
    } catch {
      setSimError('Não foi possível simular as otimizações selecionadas. Revise a seleção e tente novamente.');
    }
  };

  const handleConfirmApply = async () => {
    if (!simulationPlan || simulationPlan.summary.willApply === 0) return;
    setApplying(true);
    setSimError(null);
    try {
      const ids = simulationPlan.items.filter((i) => i.willApply).map((i) => i.id);
      const profileName = profiles.find((p) => p.id === activeProfile)?.name ?? null;
      const report = await window.coreshift.optimizations.apply({
        ids,
        confirmed: true,
        sourceProfile: activeProfile !== 'custom' ? profileName : null,
        label:
          activeProfile !== 'custom' && profileName
            ? `Perfil ${profileName} (${pluralPt(ids.length, 'otimização', 'otimizações')})`
            : undefined
      });
      setApplyReport(report);
      setConfirmingApply(false);
      const appliedIds = new Set(
        report.items
          .filter((item) => item.status === 'applied' || item.status === 'skipped')
          .map((item) => item.optimizationId)
      );
      if (appliedIds.size > 0) {
        setSelected((prev) => {
          const next = new Set(prev);
          for (const appliedId of appliedIds) next.delete(appliedId);
          return next;
        });
      }
      clearSimulation();
      await detectOptimizations();
    } catch {
      setSimError('Não foi possível concluir a aplicação. Verifique as permissões de administrador e tente novamente.');
    } finally {
      setApplying(false);
    }
  };

  const openRef = (url?: string) => {
    if (!url) return;
    void window.coreshift.app.openExternal(url);
  };

  const categoryOptions = useMemo(
    () => [
      { value: 'all', label: 'Todas as categorias' },
      ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))
    ],
    []
  );

  const riskOptions = useMemo(
    () => [
      { value: 'all', label: 'Todos os riscos' },
      { value: 'safe', label: 'Segura' },
      { value: 'moderate', label: 'Moderada' },
      { value: 'advanced', label: 'Avançada' },
      { value: 'experimental', label: 'Experimental' }
    ],
    []
  );

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      {/* Banner informativo de segurança */}
      <Panel className="border-[var(--accent-border)] bg-[var(--accent-soft)]">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <div className="text-[12.5px] space-y-1">
            <div className="font-semibold text-[var(--text-primary)]">
              {titleOverride ?? 'Otimização com backup e restauração obrigatórios'}
            </div>
            <p className="text-[var(--text-secondary)]">
              Antes de aplicar qualquer alteração, o CoreShift grava um snapshot completo com integridade SHA-256 em
              SQLite e verifica cada mudança após a gravação. Em caso de falha parcial, a alteração é revertida
              automaticamente. Nenhuma alteração ocorre sem simulação e confirmação explícita.
            </p>
          </div>
        </div>
      </Panel>

      {/* Perfis predefinidos como lista de opções selecionáveis */}
      {!defaultCategories && profiles.length > 0 && (
        <Panel
          title="Perfis predefinidos"
          description="Carregam uma simulação para revisão e nunca aplicam alterações automaticamente."
          padded={false}
        >
          <List ariaLabel="Perfis predefinidos de otimização" className="border-0">
            {profiles.map((p) => {
              const active = activeProfile === p.id;
              return (
                <ListRow key={p.id} selected={active}>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                        {p.name}
                      </span>
                      {p.optimizationIds.length > 0 && (
                        <span className="mono-num text-[11px] text-[var(--text-muted)]">
                          {p.optimizationIds.length} itens
                        </span>
                      )}
                    </div>
                    <p className="text-[12.5px] text-[var(--text-secondary)] leading-snug">
                      {p.description}
                    </p>
                  </div>
                  <div className="shrink-0">
                    <Button
                      size="sm"
                      variant={active ? 'secondary' : 'ghost'}
                      aria-pressed={active}
                      onClick={() => void handleSelectProfile(p)}
                    >
                      {active ? 'Selecionado' : 'Selecionar perfil'}
                    </Button>
                  </div>
                </ListRow>
              );
            })}
          </List>
        </Panel>
      )}

      {/* Resultado da aplicação */}
      {applyReport && (() => {
        const panelTone = resolveApplyPanelTone(applyReport.summary);
        const borderClass =
          panelTone === 'success'
            ? 'border-[var(--ok)]'
            : panelTone === 'danger'
              ? 'border-[var(--danger)]'
              : 'border-[var(--risk-moderate)]';
        const headerColorClass =
          panelTone === 'success'
            ? 'text-[var(--ok)]'
            : panelTone === 'danger'
              ? 'text-[var(--danger)]'
              : 'text-[var(--risk-moderate)]';
        const showRestartExplorer = shouldShowRestartExplorerButton(applyReport, optimizations);
        const problemItems = applyReport.items.filter(
          (i) => i.status === 'failed' || i.status === 'rolled-back'
        );

        return (
          <Panel className={borderClass} data-testid="apply-result-panel" data-tone={panelTone}>
            <div className="space-y-2.5 text-[12.5px]">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className={`flex items-center gap-2 font-semibold ${headerColorClass}`}>
                  {panelTone === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : panelTone === 'danger' ? (
                    <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{formatApplyPanelHeading(applyReport.summary)}</span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {showRestartExplorer && (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={restartingExplorer}
                      onClick={async () => {
                        setRestartingExplorer(true);
                        setExplorerMsg(null);
                        try {
                          const res = await window.coreshift.tools.restartExplorer();
                          setExplorerMsg(res.message);
                        } catch {
                          setExplorerMsg(
                            'Não foi possível reiniciar o Windows Explorer. Reinicie manualmente pelo Gerenciador de Tarefas.'
                          );
                        } finally {
                          setRestartingExplorer(false);
                        }
                      }}
                    >
                      {restartingExplorer ? 'Reiniciando Explorer…' : 'Reiniciar Windows Explorer'}
                    </Button>
                  )}
                  {applyReport.snapshotId && (
                    <Button size="sm" variant="secondary" onClick={() => setRoute('history')}>
                      Abrir restauração
                    </Button>
                  )}
                </div>
              </div>
              {explorerMsg && <div className="text-[11px] text-[var(--text-secondary)]">{explorerMsg}</div>}
              {problemItems.length > 0 && (
                <div className="space-y-2 pt-1">
                  {problemItems.map((item) => {
                    const msg = formatApplyItemProblemPt(item);
                    const hasTechDetails = Boolean(item.technicalDetails || item.reason);
                    return (
                      <div
                        key={item.optimizationId}
                        className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 space-y-1"
                      >
                        <div className={panelTone === 'danger' ? 'text-[var(--danger)] font-medium' : 'text-[var(--risk-moderate)] font-medium'}>
                          {msg.headline}
                        </div>
                        <p className="text-[var(--text-secondary)]">{msg.guidance}</p>
                        {hasTechDetails && (
                          <details className="text-[11px] text-[var(--text-muted)] pt-0.5">
                            <summary className="cursor-pointer select-none text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                              Ver detalhes técnicos
                            </summary>
                            <div className="mt-1.5 space-y-1 pl-2 border-l border-[var(--border-subtle)]">
                              {item.technicalDetails?.keyPath && (
                                <div>
                                  <span className="text-[var(--text-muted)]">Chave: </span>
                                  <span className="mono-num selectable text-[var(--text-secondary)]">
                                    {item.technicalDetails.keyPath}
                                  </span>
                                </div>
                              )}
                              {item.technicalDetails?.expectedValue && (
                                <div>
                                  <span className="text-[var(--text-muted)]">Valor esperado: </span>
                                  <span className="mono-num selectable text-[var(--text-secondary)]">
                                    {item.technicalDetails.expectedValue}
                                  </span>
                                </div>
                              )}
                              {item.technicalDetails?.readValue && (
                                <div>
                                  <span className="text-[var(--text-muted)]">Valor lido: </span>
                                  <span className="mono-num selectable text-[var(--text-secondary)]">
                                    {item.technicalDetails.readValue}
                                  </span>
                                </div>
                              )}
                              {item.reason && (
                                <div>
                                  <span className="text-[var(--text-muted)]">Motivo técnico: </span>
                                  <span className="text-[var(--text-secondary)]">{item.reason}</span>
                                </div>
                              )}
                            </div>
                          </details>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </Panel>
        );
      })()}

      {/* Barra de ações e filtros */}
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-end gap-2">
            <TextField
              label="Buscar"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar otimizações…"
              className="w-56"
            />

            {!defaultCategories && (
              <Select
                label="Categoria"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                options={categoryOptions}
              />
            )}

            <Select
              label="Risco"
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value)}
              options={riskOptions}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={selectAllFiltered}>
              Selecionar elegíveis
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={selected.size === 0}
              onClick={() => {
                setSelected(new Set());
                setActiveProfile('custom');
              }}
            >
              Limpar seleção ({selected.size})
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={detecting}
              icon={<ScanSearch className="w-3.5 h-3.5" />}
              onClick={() => void detectOptimizations()}
            >
              {detecting ? 'Detectando…' : 'Detectar estado'}
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={simulating}
              disabled={selected.size === 0}
              disabledReason={selected.size === 0 ? 'Selecione ao menos uma otimização elegível' : undefined}
              icon={<FlaskConical className="w-3.5 h-3.5" />}
              onClick={() => void handleSimulate()}
            >
              {simulating ? 'Simulando…' : `Simular (${selected.size})`}
            </Button>
          </div>
        </div>
      </Panel>

      {simError && <Toast tone="danger" message={simError} onDismiss={() => setSimError(null)} />}

      {/* Resultado da simulação + confirmação de aplicação com backup */}
      {simulationPlan && (
        <Panel
          title="Revisão da simulação"
          description={`${formatCountSummaryPt(
            [
              { count: simulationPlan.summary.willApply, singular: 'aplicável', plural: 'aplicáveis' },
              { count: simulationPlan.summary.skipped, singular: 'ignorada', plural: 'ignoradas' }
            ],
            'nenhum item elegível'
          )} • Risco máximo: ${
            RISK_LABELS[simulationPlan.summary.highestRisk as RiskLevel] ?? simulationPlan.summary.highestRisk
          } • ${RESTART_LABELS[simulationPlan.summary.restart]}${
            simulationPlan.summary.requiresAdmin ? ' • Requer administrador' : ''
          }`}
          actions={
            <div className="flex items-center gap-2">
              {simulationPlan.applyAvailable && simulationPlan.summary.willApply > 0 && !confirmingApply && (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Play className="w-3.5 h-3.5" />}
                  onClick={() => setConfirmingApply(true)}
                >
                  Criar backup e aplicar ({simulationPlan.summary.willApply})
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setConfirmingApply(false);
                  clearSimulation();
                }}
              >
                Fechar simulação
              </Button>
            </div>
          }
          className="border-[var(--accent-border)] space-y-4"
        >
          {confirmingApply && (
            <Panel className="border-[var(--warn)] bg-[var(--bg-elevated)] space-y-2.5 text-[12.5px]">
              <div className="font-semibold text-[var(--warn)] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                Confirmar aplicação com backup automático
              </div>
              <p className="text-[var(--text-secondary)]">
                O CoreShift criará um snapshot SHA-256 de todos os valores originais antes de aplicar{' '}
                <strong>{pluralPt(simulationPlan.summary.willApply, 'otimização', 'otimizações')}</strong>. Você poderá
                reverter individualmente ou restaurar o lote inteiro em <strong>Histórico e restauração</strong>.
              </p>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  loading={applying}
                  icon={<ShieldCheck className="w-3.5 h-3.5" />}
                  onClick={() => void handleConfirmApply()}
                >
                  {applying ? 'Aplicando e verificando…' : 'Confirmar e aplicar agora'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={applying}
                  onClick={() => setConfirmingApply(false)}
                >
                  Cancelar
                </Button>
              </div>
            </Panel>
          )}

          <List ariaLabel="Itens da simulação" className="border-t border-[var(--border-subtle)]">
            {simulationPlan.items.map((item) => (
              <ListRow key={item.id} className="flex-col items-stretch gap-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="font-semibold text-[12.5px] text-[var(--text-primary)]">{item.name}</span>
                    <RiskMeter level={item.risk as RiskLevel} />
                    <StateBadge state={resolveSimulationItemBadgeState(item, detections[item.id])} />
                  </div>
                  <span className="mono-num text-[11px] text-[var(--text-muted)]">{item.id}</span>
                </div>

                {item.blockDetails.length > 0 && (
                  <div className="text-[12.5px] text-[var(--warn)] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{item.blockDetails.join(' ')}</span>
                  </div>
                )}

                {item.changes.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                          <th className="py-1 pr-3 font-medium">Entrada do Registro</th>
                          <th className="py-1 pr-3 font-medium">Atual</th>
                          <th className="py-1 pr-3 font-medium">Pretendido</th>
                          <th className="py-1 font-medium">Reversão</th>
                        </tr>
                      </thead>
                      <tbody>
                        {item.changes.map((c, idx) => (
                          <tr key={idx} className="border-b border-[var(--border-subtle)] last:border-0">
                            <td className="py-1.5 pr-3 mono-num selectable">
                              {c.change.hive}\{c.change.key}\{c.change.name}
                            </td>
                            <td className="py-1.5 pr-3 mono-num text-[var(--text-secondary)]">
                              {c.current.exists ? String(c.current.value) : '(não existe)'}
                            </td>
                            <td className="py-1.5 pr-3 mono-num text-[var(--accent)]">
                              {String(c.change.target)} ({c.change.valueType})
                            </td>
                            <td className="py-1.5 text-[var(--text-secondary)]">
                              {c.revertStrategy === 'restore-value'
                                ? 'Restaurar valor original'
                                : c.revertStrategy === 'delete-value'
                                  ? 'Remover valor criado'
                                  : 'Sem alteração'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </ListRow>
            ))}
          </List>
        </Panel>
      )}

      {/* Lista de otimizações */}
      <Panel padded={false}>
        {filtered.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Sliders className="w-5 h-5" />}
              title="Nenhuma otimização encontrada com estes filtros"
              description="Limpe os filtros ativos ou altere a busca para visualizar todo o catálogo disponível."
              actionLabel="Limpar filtros"
              onAction={() => {
                setSearch('');
                setCategoryFilter('all');
                setRiskFilter('all');
              }}
            />
          </div>
        ) : (
          <List ariaLabel="Catálogo de otimizações" className="border-0">
            {filtered.map((opt) => {
              const det = detections[opt.id];
              const isApplied = det?.state === 'applied';
              const isSelectable = !opt.detectOnly && !isApplied;
              const isSelected = isSelectable && selected.has(opt.id);
              return (
                <ListRow key={opt.id} selected={isSelected} className="flex-col items-stretch gap-2.5 py-3.5 px-4">
                  <div className="flex items-start justify-between gap-4 flex-wrap lg:flex-nowrap">
                    <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                      <Checkbox
                        label={opt.name}
                        description={opt.description}
                        checked={isSelected}
                        disabled={!isSelectable}
                        onChange={() => toggleSelect(opt.id)}
                      />
                      <div className="flex items-center gap-2 flex-wrap pl-6">
                        <span className="text-[11px] px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                          {CATEGORY_LABELS[opt.category]}
                        </span>
                        {opt.requiresAdmin && (
                          <span className="text-[11px] px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--warn)]">
                            Requer administrador
                          </span>
                        )}
                        {opt.detectOnly && (
                          <span className="text-[11px] px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--info)]">
                            Somente diagnóstico
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Posição padronizada: RiskMeter + ChangeNote + StateBadge */}
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <div className="flex items-center gap-3 flex-wrap justify-end">
                        <RiskMeter level={opt.risk} />
                        <StateBadge state={det?.state ?? 'unknown'} />
                      </div>
                      <ChangeNote reversible={opt.reversible} restart={opt.restart} />
                    </div>
                  </div>

                  <div className="pl-7 grid grid-cols-1 md:grid-cols-3 gap-3 text-[12.5px] pt-2 border-t border-[var(--border-subtle)]">
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Finalidade</span>
                      <span className="text-[var(--text-secondary)]">{opt.purpose}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Efeitos colaterais</span>
                      <span className="text-[var(--text-secondary)]">{opt.sideEffects.join(' ')}</span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] text-[var(--text-muted)] block">
                        Reinicialização e evidências
                      </span>
                      <div className="text-[var(--text-secondary)]">{RESTART_LABELS[opt.restart]}</div>
                      <div className="flex flex-wrap gap-1.5">
                        {opt.evidence.map((ev, idx) =>
                          ev.url ? (
                            <Button
                              key={idx}
                              size="sm"
                              variant="ghost"
                              icon={<ExternalLink className="w-3 h-3" />}
                              onClick={() => openRef(ev.url)}
                              className="h-6 px-1.5 text-[11px] text-[var(--accent)]"
                            >
                              {ev.title}
                            </Button>
                          ) : (
                            <span key={idx} className="text-[11px] text-[var(--text-muted)]">
                              {ev.title}
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                </ListRow>
              );
            })}
          </List>
        )}
      </Panel>
    </div>
  );
}
