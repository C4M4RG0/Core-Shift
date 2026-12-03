import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  ExternalLink,
  FlaskConical,
  Info,
  Lock,
  ScanSearch,
  Square
} from 'lucide-react';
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

export function OptimizationsPage() {
  const optimizations = useAppStore((s) => s.optimizations);
  const detections = useAppStore((s) => s.detections);
  const detecting = useAppStore((s) => s.detecting);
  const simulationPlan = useAppStore((s) => s.simulationPlan);
  const simulating = useAppStore((s) => s.simulating);
  const detectOptimizations = useAppStore((s) => s.detectOptimizations);
  const simulateOptimizations = useAppStore((s) => s.simulateOptimizations);
  const clearSimulation = useAppStore((s) => s.clearSimulation);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [riskFilter, setRiskFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [simError, setSimError] = useState<string | null>(null);

  useEffect(() => {
    if (Object.keys(detections).length === 0 && optimizations.length > 0 && !detecting) {
      void detectOptimizations();
    }
  }, [optimizations.length]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return optimizations.filter((opt) => {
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
  }, [optimizations, categoryFilter, riskFilter, search]);

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelected(new Set(filtered.filter((o) => !o.detectOnly).map((o) => o.id)));
  };

  const handleSimulate = async () => {
    if (selected.size === 0) return;
    setSimError(null);
    try {
      await simulateOptimizations(Array.from(selected));
    } catch (err) {
      setSimError(err instanceof Error ? err.message : String(err));
    }
  };

  const openRef = (url?: string) => {
    if (!url) return;
    void window.coreshift.app.openExternal(url);
  };

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {/* Banner de segurança v0.1.0 */}
      <div
        className="card p-4 flex items-start gap-3"
        style={{ borderColor: 'var(--accent-border)', backgroundColor: 'var(--accent-soft)' }}
      >
        <Info className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
        <div className="text-xs space-y-1">
          <div className="font-semibold text-[var(--text-primary)]">
            Motor de otimização em modo detecção e simulação (v0.1.0)
          </div>
          <p className="text-[var(--text-secondary)]">
            Nenhuma alteração real é feita no Windows nesta versão. Você pode detectar o estado real de cada
            configuração no seu computador e simular alterações em lote para inspecionar chaves do Registro,
            valores atuais, valores pretendidos e estratégia de reversão. A aplicação real será liberada na v0.2.0
            junto com o módulo obrigatório de Backup e Restauração.
          </p>
        </div>
      </div>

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
            onClick={() => setSelected(new Set())}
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

      {/* Resultado da simulação */}
      {simulationPlan && (
        <div className="card p-4 space-y-4 border-[var(--accent-border)]">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-[var(--accent)]" />
                Resultado da simulação
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {simulationPlan.summary.willApply} aplicável(is) • {simulationPlan.summary.skipped} ignorada(s) •
                Risco máximo: <strong className="uppercase">{simulationPlan.summary.highestRisk}</strong> •{' '}
                {RESTART_LABELS[simulationPlan.summary.restart]}
                {simulationPlan.summary.requiresAdmin ? ' • Requer administrador' : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled
                title={simulationPlan.applyUnavailableReason}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] text-[var(--text-muted)] border border-[var(--border-subtle)] cursor-not-allowed"
              >
                <Lock className="w-3.5 h-3.5" />
                Aplicar (disponível na v0.2.0)
              </button>
              <button
                type="button"
                onClick={clearSimulation}
                className="px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>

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
                      {item.willApply ? 'Seria aplicada' : 'Ignorada'}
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
          const isSelected = selected.has(opt.id);
          return (
            <div key={opt.id} className="card p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => toggleSelect(opt.id)}
                    className="mt-0.5 text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer shrink-0"
                    title="Selecionar para simulação"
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
