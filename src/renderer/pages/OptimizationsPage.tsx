import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  ExternalLink,
  FlaskConical,
  Play,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Square
} from 'lucide-react';
import type { ApplyExecutionReport, OptimizationProfile } from '@shared/types/backup';
import type { OptimizationCategory, RiskLevel } from '@shared/types/optimization';
import { OptimizationStateBadge, RiskBadge } from '@renderer/components/StatusBadge';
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
      } catch (err) {
        setSimError(err instanceof Error ? err.message : String(err));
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
    } catch (err) {
      setSimError(err instanceof Error ? err.message : String(err));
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
            ? `Perfil ${profileName} (${ids.length} otimizações)`
            : undefined
      });
      setApplyReport(report);
      setConfirmingApply(false);
      // Desmarca automaticamente as caixas de seleção dos itens aplicados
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
    } catch (err) {
      setSimError(err instanceof Error ? err.message : String(err));
    } finally {
      setApplying(false);
    }
  };

  const openRef = (url?: string) => {
    if (!url) return;
    void window.coreshift.app.openExternal(url);
  };

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {/* Banner informativo v0.2.0 */}
      <div
        className="card p-4 flex items-start gap-3"
        style={{ borderColor: 'var(--accent-border)', backgroundColor: 'var(--accent-soft)' }}
      >
        <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
        <div className="text-xs space-y-1">
          <div className="font-semibold text-[var(--text-primary)]">
            {titleOverride ?? 'Motor de otimização com Backup e Restauração obrigatórios (v0.2.0)'}
          </div>
          <p className="text-[var(--text-secondary)]">
            Antes de aplicar qualquer alteração, o CoreShift grava um snapshot completo com integridade SHA-256 em
            SQLite e verifica cada mudança após a gravação. Em caso de falha parcial, a alteração é revertida
            automaticamente. Nenhuma alteração ocorre sem simulação e confirmação explícita.
          </p>
        </div>
      </div>

      {/* Perfis predefinidos (oculto na tela filtrada de Privacidade) */}
      {!defaultCategories && profiles.length > 0 && (
        <div className="card p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="w-4 h-4 text-[var(--accent)]" />
            Perfis predefinidos (carregam simulação para revisão — nunca aplicam automaticamente)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {profiles.map((p) => {
              const active = activeProfile === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void handleSelectProfile(p)}
                  className="card-elevated p-3 text-left space-y-1 transition-colors cursor-pointer"
                  style={{
                    borderColor: active ? 'var(--accent-border)' : 'var(--border-subtle)',
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-elevated)'
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-xs">{p.name}</span>
                    {p.optimizationIds.length > 0 && (
                      <span className="mono-num text-[10px] text-[var(--text-muted)]">
                        {p.optimizationIds.length} itens
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-snug">{p.description}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Resultado da aplicação */}
      {applyReport && (
        <div className="card p-4 space-y-2.5 border-[var(--ok)]/40 text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 font-semibold text-[var(--ok)]">
              <CheckCircle2 className="w-4 h-4" />
              Execução concluída: {applyReport.summary.applied} aplicada(s), {applyReport.summary.skipped} ignorada(s),{' '}
              {applyReport.summary.rolledBack} revertida(s) por falha, {applyReport.summary.failed} erro(s)
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {applyReport.items.some((item) => {
                if (item.status !== 'applied') return false;
                const def = optimizations.find((o) => o.id === item.optimizationId);
                return def?.restart === 'explorer';
              }) && (
                <button
                  type="button"
                  disabled={restartingExplorer}
                  onClick={async () => {
                    setRestartingExplorer(true);
                    setExplorerMsg(null);
                    try {
                      const res = await window.coreshift.tools.restartExplorer();
                      setExplorerMsg(res.message);
                    } catch (err) {
                      setExplorerMsg(err instanceof Error ? err.message : String(err));
                    } finally {
                      setRestartingExplorer(false);
                    }
                  }}
                  className="cs-focus-ring px-3 py-1 rounded-lg border border-[var(--warn)]/60 bg-[var(--bg-elevated)] text-[var(--warn)] cursor-pointer disabled:opacity-50"
                  title="Ação explícita opcional: reinicia explorer.exe para aplicar alterações de interface imediatamente"
                >
                  {restartingExplorer ? 'Reiniciando Explorer…' : 'Reiniciar Windows Explorer (opcional)'}
                </button>
              )}
              {applyReport.snapshotId && (
                <button
                  type="button"
                  onClick={() => setRoute('history')}
                  className="cs-focus-ring px-3 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--accent)] cursor-pointer"
                >
                  Ver snapshot e restauração →
                </button>
              )}
            </div>
          </div>
          {explorerMsg && <div className="text-[11px] text-[var(--text-secondary)]">{explorerMsg}</div>}
          {applyReport.items.some((i) => i.status === 'failed' || i.status === 'rolled-back') && (
            <div className="space-y-1 text-[var(--warn)]">
              {applyReport.items
                .filter((i) => i.status === 'failed' || i.status === 'rolled-back')
                .map((i) => (
                  <div key={i.optimizationId}>
                    • {i.optimizationName}: {i.status} — {i.reason}
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Barra de ações e filtros */}
      <div className="card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar otimizações…"
            className="px-3 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] w-52"
          />

          {!defaultCategories && (
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            >
              <option value="all">Todas as categorias</option>
              {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          )}

          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
          >
            <option value="all">Todos os riscos</option>
            <option value="safe">Segura</option>
            <option value="moderate">Moderada</option>
            <option value="advanced">Avançada</option>
            <option value="experimental">Experimental</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={selectAllFiltered}
            className="px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            Selecionar elegíveis
          </button>
          <button
            type="button"
            onClick={() => {
              setSelected(new Set());
              setActiveProfile('custom');
            }}
            disabled={selected.size === 0}
            className="px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
          >
            Limpar seleção ({selected.size})
          </button>
          <button
            type="button"
            onClick={() => void detectOptimizations()}
            disabled={detecting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
          >
            <ScanSearch className="w-3.5 h-3.5" />
            {detecting ? 'Detectando…' : 'Detectar estado'}
          </button>
          <button
            type="button"
            onClick={() => void handleSimulate()}
            disabled={selected.size === 0 || simulating}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium text-[#061210] disabled:opacity-40 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            {simulating ? 'Simulando…' : `Simular (${selected.size})`}
          </button>
        </div>
      </div>

      {simError && (
        <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{simError}</div>
      )}

      {/* Resultado da simulação + confirmação de aplicação com backup */}
      {simulationPlan && (
        <div className="card p-4 space-y-4 border-[var(--accent-border)]">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-[var(--accent)]" />
                Revisão da simulação
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {simulationPlan.summary.willApply} aplicável(is) • {simulationPlan.summary.skipped} ignorada(s) •
                Risco máximo: <strong className="uppercase">{simulationPlan.summary.highestRisk}</strong> •{' '}
                {RESTART_LABELS[simulationPlan.summary.restart]}
                {simulationPlan.summary.requiresAdmin ? ' • Requer administrador' : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {simulationPlan.applyAvailable && simulationPlan.summary.willApply > 0 && !confirmingApply && (
                <button
                  type="button"
                  onClick={() => setConfirmingApply(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium text-[#061210] cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Play className="w-3.5 h-3.5" />
                  Criar backup e aplicar ({simulationPlan.summary.willApply})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setConfirmingApply(false);
                  clearSimulation();
                }}
                className="px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>

          {confirmingApply && (
            <div className="card-elevated p-3.5 border border-[var(--warn)]/50 space-y-2.5 text-xs">
              <div className="font-semibold text-[var(--warn)] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                Confirmar aplicação com backup automático
              </div>
              <p className="text-[var(--text-secondary)]">
                O CoreShift criará um snapshot SHA-256 de todos os valores originais antes de aplicar{' '}
                <strong>{simulationPlan.summary.willApply}</strong> otimização(ões). Você poderá reverter
                individualmente ou restaurar o lote inteiro em <strong>Histórico e restauração</strong>.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => void handleConfirmApply()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium text-[#061210] cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {applying ? 'Aplicando e verificando…' : 'Confirmar e aplicar agora'}
                </button>
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => setConfirmingApply(false)}
                  className="px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            {simulationPlan.items.map((item) => (
              <div key={item.id} className="card-elevated p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{item.name}</span>
                    <RiskBadge risk={item.risk as RiskLevel} />
                    <span
                      className="px-2 py-0.5 rounded-full text-[11px]"
                      style={{
                        backgroundColor: item.willApply ? 'rgba(52,211,153,0.14)' : 'rgba(148,163,184,0.14)',
                        color: item.willApply ? '#34d399' : 'var(--text-secondary)'
                      }}
                    >
                      {item.willApply ? 'Será aplicada' : 'Ignorada'}
                    </span>
                  </div>
                  <span className="mono-num text-[11px] text-[var(--text-muted)]">{item.id}</span>
                </div>

                {item.blockDetails.length > 0 && (
                  <div className="text-[var(--warn)] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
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
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Lista de otimizações */}
      <div className="space-y-2.5">
        {filtered.map((opt) => {
          const det = detections[opt.id];
          const isApplied = det?.state === 'applied';
          const isSelectable = !opt.detectOnly && !isApplied;
          const isSelected = isSelectable && selected.has(opt.id);
          return (
            <div key={opt.id} className="card p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <button
                    type="button"
                    disabled={!isSelectable}
                    aria-disabled={!isSelectable}
                    aria-label={
                      isApplied
                        ? `${opt.name} (já aplicada)`
                        : opt.detectOnly
                          ? `${opt.name} (somente detecção)`
                          : `Selecionar ${opt.name}`
                    }
                    onClick={() => toggleSelect(opt.id)}
                    className="mt-0.5 text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer shrink-0 disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:text-[var(--text-secondary)]"
                    title={
                      isApplied
                        ? 'Já aplicada — use Histórico e restauração para reverter'
                        : opt.detectOnly
                          ? 'Somente detecção'
                          : 'Selecionar para simulação'
                    }
                  >
                    {isSelected ? (
                      <CheckSquare className="w-4 h-4 text-[var(--accent)]" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm">{opt.name}</span>
                      <RiskBadge risk={opt.risk} />
                      <OptimizationStateBadge state={det?.state} />
                      <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                        {CATEGORY_LABELS[opt.category]}
                      </span>
                      {opt.requiresAdmin && (
                        <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--warn)]">
                          Requer admin
                        </span>
                      )}
                      {opt.detectOnly && (
                        <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--info)]">
                          Somente diagnóstico
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">{opt.description}</p>
                  </div>
                </div>
                <span className="mono-num text-[11px] text-[var(--text-muted)] shrink-0 hidden lg:inline">
                  {opt.id}
                </span>
              </div>

              <div className="pl-7 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-1 border-t border-[var(--border-subtle)]">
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
                  <div className="flex flex-wrap gap-2">
                    {opt.evidence.map((ev, idx) =>
                      ev.url ? (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => openRef(ev.url)}
                          className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          {ev.title}
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      ) : (
                        <span key={idx} className="text-[11px] text-[var(--text-muted)]">
                          {ev.title}
                        </span>
                      )
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
