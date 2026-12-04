import { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Cpu,
  ExternalLink,
  GitCompare,
  Info,
  Package,
  RefreshCw
} from 'lucide-react';
import type { InventoryCaptureSummary } from '@shared/types/inventory';
import type {
  DriverVersionDiff,
  UpdateInstallResult,
  UpdatesDriversReport
} from '@shared/types/updates-drivers';
import { MetricCard } from '@renderer/components/MetricCard';
import { formatDateTime, textOrUnavailable } from '@renderer/lib/format';

const RESULT_STYLE: Record<UpdateInstallResult, { label: string; bg: string; color: string }> = {
  succeeded: { label: 'Instalada', bg: 'rgba(52, 211, 153, 0.14)', color: '#34d399' },
  failed: { label: 'Falhou', bg: 'rgba(244, 63, 94, 0.16)', color: '#f43f5e' },
  'in-progress': { label: 'Em andamento', bg: 'rgba(79, 140, 255, 0.15)', color: '#4f8cff' },
  aborted: { label: 'Cancelada', bg: 'rgba(245, 165, 36, 0.16)', color: '#f5a524' },
  unknown: { label: 'Desconhecido', bg: 'rgba(148, 163, 184, 0.14)', color: 'var(--text-secondary)' }
};

export function UpdatesDriversTab() {
  const [report, setReport] = useState<UpdatesDriversReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<'updates' | 'drivers'>('updates');

  // Filtros
  const [updateSearch, setUpdateSearch] = useState('');
  const [resultFilter, setResultFilter] = useState<UpdateInstallResult | 'all'>('all');
  const [driverSearch, setDriverSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');

  // Comparação de versões de drivers entre capturas de inventário
  const [captures, setCaptures] = useState<InventoryCaptureSummary[]>([]);
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [driverDiffs, setDriverDiffs] = useState<DriverVersionDiff[] | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [rep, caps] = await Promise.all([
        window.coreshift.updatesDrivers.query({ maxUpdates: 80, maxDrivers: 250, failureWindowDays: 30 }),
        window.coreshift.inventory.list(50)
      ]);
      setReport(rep);
      setCaptures(caps);
      if (caps.length >= 2 && !fromId && !toId) {
        setFromId(caps[1]!.id);
        setToId(caps[0]!.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const driverClasses = useMemo(() => {
    const set = new Set<string>();
    for (const d of report?.drivers ?? []) {
      if (d.deviceClass) set.add(d.deviceClass);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [report]);

  const filteredUpdates = useMemo(() => {
    const q = updateSearch.trim().toLowerCase();
    return (report?.updates ?? []).filter((u) => {
      if (resultFilter !== 'all' && u.result !== resultFilter) return false;
      if (q && !`${u.kb ?? ''} ${u.title} ${u.source}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [report, updateSearch, resultFilter]);

  const filteredDrivers = useMemo(() => {
    const q = driverSearch.trim().toLowerCase();
    return (report?.drivers ?? []).filter((d) => {
      if (classFilter !== 'all' && d.deviceClass !== classFilter) return false;
      if (
        q &&
        !`${d.deviceName} ${d.manufacturer ?? ''} ${d.driverProvider ?? ''} ${d.driverVersion ?? ''} ${d.infName ?? ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [report, driverSearch, classFilter]);

  const handleCompareDrivers = async () => {
    if (!fromId || !toId) return;
    setCompareError(null);
    try {
      const diffs = await window.coreshift.updatesDrivers.compareCaptures(fromId, toId);
      setDriverDiffs(diffs);
    } catch (err) {
      setCompareError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4">
      <div
        className="card p-3.5 flex items-start gap-3 text-xs"
        style={{ borderColor: 'var(--accent-border)', backgroundColor: 'var(--accent-soft)' }}
      >
        <Info className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
        <div className="text-[var(--text-secondary)]">
          <strong className="text-[var(--text-primary)]">Modo inventário (sem catálogo externo):</strong> lista
          atualizações do Windows e drivers diretamente das fontes locais do sistema. Download, instalação e rollback
          de drivers não são realizados nesta etapa.
        </div>
      </div>

      {/* Cards de resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <MetricCard
          label="Atualizações registradas"
          value={report ? String(report.counts.updatesTotal) : '…'}
          sublabel="Windows Update Agent / HotFixes"
          icon={<Package className="w-4 h-4" />}
        />
        <MetricCard
          label="Falhas de instalação"
          value={report ? String(report.counts.updatesFailed) : '…'}
          sublabel="ResultCode = Failed"
          accentColor="#f43f5e"
        />
        <MetricCard
          label="Drivers inventariados"
          value={report ? String(report.counts.driversTotal) : '…'}
          sublabel="Win32_PnPSignedDriver"
          icon={<Cpu className="w-4 h-4" />}
        />
        <MetricCard
          label="Proximidades com falhas"
          value={report ? String(report.counts.proximitiesTotal) : '…'}
          sublabel="Janela de 72h pós-instalação"
          accentColor="#f5a524"
        />
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      {/* Status das fontes */}
      {report && report.sources.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {report.sources.map((s, idx) => (
            <div key={idx} className="card px-3.5 py-2.5 text-xs flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium truncate">{s.name}</div>
                {s.detail && <div className="text-[11px] text-[var(--text-muted)] truncate">{s.detail}</div>}
              </div>
              <span
                className="px-2 py-0.5 rounded-full text-[11px] shrink-0"
                style={{
                  backgroundColor: s.status === 'ok' ? 'rgba(52,211,153,0.14)' : 'rgba(245,165,36,0.16)',
                  color: s.status === 'ok' ? '#34d399' : '#f5a524'
                }}
              >
                {s.status === 'ok' ? `${s.itemsRead} itens` : 'Indisponível'}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Proximidade temporal entre atualizações e falhas */}
      {report && report.proximities.length > 0 && (
        <div className="card p-4 space-y-2.5 border-[var(--warn)]/40">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Clock className="w-4 h-4 text-[var(--warn)]" />
            Proximidade temporal entre atualizações e falhas (não comprova causa)
          </div>
          <div className="space-y-2">
            {report.proximities.slice(0, 10).map((p) => (
              <div key={p.id} className="card-elevated p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-medium text-[var(--warn)]">
                    Proximidade temporal (+{p.deltaHours}h após instalação)
                  </span>
                  <span className="mono-num text-[11px] text-[var(--text-muted)]">
                    {formatDateTime(p.updateTime)} → {formatDateTime(p.failureTime)}
                  </span>
                </div>
                <div>
                  Atualização <strong>{p.updateKb ? `${p.updateKb} — ` : ''}{p.updateTitle}</strong> seguida de{' '}
                  <strong>{p.failureSummary}</strong>.
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">{p.note}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Alternador Atualizações vs Drivers */}
      <div className="card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setSection('updates')}
            className="px-3 py-1 rounded-md cursor-pointer"
            style={{
              backgroundColor: section === 'updates' ? 'var(--accent-soft)' : 'transparent',
              color: section === 'updates' ? 'var(--accent)' : 'var(--text-secondary)'
            }}
          >
            Atualizações ({filteredUpdates.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('drivers')}
            className="px-3 py-1 rounded-md cursor-pointer"
            style={{
              backgroundColor: section === 'drivers' ? 'var(--accent-soft)' : 'transparent',
              color: section === 'drivers' ? 'var(--accent)' : 'var(--text-secondary)'
            }}
          >
            Drivers ({filteredDrivers.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {section === 'updates' ? (
            <>
              <select
                value={resultFilter}
                onChange={(e) => setResultFilter(e.target.value as UpdateInstallResult | 'all')}
                className="px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
              >
                <option value="all">Todos os resultados</option>
                <option value="succeeded">Instaladas</option>
                <option value="failed">Falhas</option>
                <option value="aborted">Canceladas</option>
              </select>
              <input
                type="text"
                value={updateSearch}
                onChange={(e) => setUpdateSearch(e.target.value)}
                placeholder="Buscar KB ou título…"
                className="px-3 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] outline-none focus:border-[var(--accent)] w-52"
              />
            </>
          ) : (
            <>
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] max-w-48"
              >
                <option value="all">Todas as classes</option>
                {driverClasses.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={driverSearch}
                onChange={(e) => setDriverSearch(e.target.value)}
                placeholder="Buscar dispositivo, fabricante ou versão…"
                className="px-3 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] outline-none focus:border-[var(--accent)] w-56"
              />
            </>
          )}

          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      {/* Lista de atualizações ou tabela de drivers + comparação */}
      {section === 'updates' ? (
        <div className="card p-4 space-y-2">
          {filteredUpdates.length > 0 ? (
            filteredUpdates.map((u) => {
              const st = RESULT_STYLE[u.result];
              return (
                <div
                  key={u.uid}
                  className="card-elevated p-3 flex items-start justify-between gap-3 flex-wrap text-xs"
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-medium"
                        style={{ backgroundColor: st.bg, color: st.color }}
                      >
                        {st.label}
                      </span>
                      {u.kb && (
                        <span className="px-2 py-0.5 rounded bg-[var(--bg-surface)] mono-num text-[11px] font-semibold">
                          {u.kb}
                        </span>
                      )}
                      <span className="font-semibold text-[var(--text-primary)]">{u.title}</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {formatDateTime(u.installedAt)} • Fonte: {u.source}
                    </div>
                  </div>
                  {u.supportUrl && (
                    <button
                      type="button"
                      onClick={() => void window.coreshift.app.openExternal(u.supportUrl!)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-[11px] text-[var(--accent)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                    >
                      Página oficial
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })
          ) : (
            <div className="text-center text-xs text-[var(--text-muted)] py-4">
              {loading ? 'Consultando histórico de atualizações…' : 'Nenhuma atualização encontrada com estes filtros.'}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Comparação de versões de drivers entre capturas de inventário */}
          {captures.length >= 2 && (
            <div className="card p-4 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-semibold">Comparar versões de drivers entre capturas</h3>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Usa as capturas salvas na aba Inventário e mudanças externas.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={fromId}
                    onChange={(e) => setFromId(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] max-w-48"
                  >
                    {captures.map((c) => (
                      <option key={c.id} value={c.id}>
                        Base: {c.label}
                      </option>
                    ))}
                  </select>
                  <span className="text-[var(--text-muted)]">→</span>
                  <select
                    value={toId}
                    onChange={(e) => setToId(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] max-w-48"
                  >
                    {captures.map((c) => (
                      <option key={c.id} value={c.id}>
                        Atual: {c.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleCompareDrivers()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
                  >
                    <GitCompare className="w-3.5 h-3.5" />
                    Comparar drivers
                  </button>
                </div>
              </div>

              {compareError && <div className="text-xs text-[var(--danger)]">{compareError}</div>}

              {driverDiffs && (
                driverDiffs.length === 0 ? (
                  <div className="text-xs text-[var(--ok)]">
                    Nenhuma alteração de versão de driver entre as capturas selecionadas.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                          <th className="py-1.5 pr-3 font-medium">Tipo</th>
                          <th className="py-1.5 pr-3 font-medium">Dispositivo</th>
                          <th className="py-1.5 pr-3 font-medium">Versão anterior</th>
                          <th className="py-1.5 font-medium">Versão atual</th>
                        </tr>
                      </thead>
                      <tbody>
                        {driverDiffs.map((d) => (
                          <tr key={d.id} className="border-b border-[var(--border-subtle)] last:border-0">
                            <td className="py-1.5 pr-3 uppercase text-[11px]">{d.kind}</td>
                            <td className="py-1.5 pr-3 font-medium">{d.deviceName}</td>
                            <td className="py-1.5 pr-3 mono-num text-[var(--text-secondary)]">
                              {d.previousVersion ?? '—'}
                            </td>
                            <td className="py-1.5 mono-num text-[var(--accent)]">{d.currentVersion ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </div>
          )}

          {/* Tabela de drivers */}
          <div className="card p-4 overflow-x-auto">
            {filteredDrivers.length > 0 ? (
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                    <th className="py-2 pr-3 font-medium">Dispositivo</th>
                    <th className="py-2 pr-3 font-medium">Classe</th>
                    <th className="py-2 pr-3 font-medium">Fabricante / Provedor</th>
                    <th className="py-2 pr-3 font-medium">Versão</th>
                    <th className="py-2 pr-3 font-medium">Data</th>
                    <th className="py-2 font-medium">Assinado</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDrivers.map((d) => (
                    <tr key={d.id} className="border-b border-[var(--border-subtle)] last:border-0">
                      <td className="py-2 pr-3 font-medium">
                        <div>{d.deviceName}</div>
                        {d.infName && <div className="text-[10px] text-[var(--text-muted)] mono-num">{d.infName}</div>}
                      </td>
                      <td className="py-2 pr-3 text-[var(--text-secondary)]">{textOrUnavailable(d.deviceClass)}</td>
                      <td className="py-2 pr-3 text-[var(--text-secondary)]">
                        {textOrUnavailable(d.driverProvider ?? d.manufacturer)}
                      </td>
                      <td className="py-2 pr-3 mono-num">{textOrUnavailable(d.driverVersion)}</td>
                      <td className="py-2 pr-3 mono-num text-[var(--text-secondary)]">
                        {d.driverDate ? new Date(d.driverDate).toLocaleDateString('pt-BR') : 'Não disponível'}
                      </td>
                      <td className="py-2 text-[11px]">
                        {d.isSigned === null ? '—' : d.isSigned ? 'Sim' : 'Não'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="text-center text-xs text-[var(--text-muted)] py-4">
                {loading ? 'Coletando inventário de drivers…' : 'Nenhum driver encontrado com estes filtros.'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
