import { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  ExternalLink,
  GitCompare,
  Info,
  RefreshCw
} from 'lucide-react';
import type { InventoryCaptureSummary } from '@shared/types/inventory';
import type {
  DriverCaptureComparison,
  UpdateInstallResult,
  UpdatesDriversReport
} from '@shared/types/updates-drivers';
import { formatDateTime, textOrUnavailable } from '@renderer/lib/format';
import {
  Button,
  EmptyState,
  List,
  ListRow,
  Panel,
  SegmentedControl,
  Select,
  TextField,
  Toast
} from '@renderer/components/ui';

const RESULT_BADGE: Record<UpdateInstallResult, { label: string; className: string }> = {
  succeeded: { label: 'Instalada', className: 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]' },
  failed: { label: 'Falhou', className: 'bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]' },
  'in-progress': { label: 'Em andamento', className: 'bg-[var(--accent-soft)] text-[var(--accent)]' },
  aborted: { label: 'Cancelada', className: 'bg-[var(--risk-moderate-bg)] text-[var(--risk-moderate)]' },
  unknown: { label: 'Desconhecido', className: 'bg-[var(--neutral-bg)] text-[var(--text-secondary)]' }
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
  const [driverComparison, setDriverComparison] = useState<DriverCaptureComparison | null>(null);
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
    } catch {
      setError('Não foi possível consultar o histórico de atualizações e drivers.');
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
      setDriverComparison(await window.coreshift.updatesDrivers.compareCaptures(fromId, toId));
    } catch {
      setCompareError('Não foi possível comparar os drivers entre as capturas selecionadas.');
    }
  };

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex items-start gap-3 text-xs">
          <Info className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
          <div className="text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)]">Modo inventário (sem catálogo externo):</strong> lista
            atualizações do Windows e drivers diretamente das fontes locais do sistema. Download, instalação e rollback
            de drivers não são realizados nesta etapa.
          </div>
        </div>
      </Panel>

      {/* Resumo numérico */}
      <Panel>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="space-y-1">
            <div className="text-xs text-[var(--text-secondary)]">Atualizações registradas</div>
            {loading || !report ? (
              <div
                className="h-[26px] w-14 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] animate-pulse"
                aria-busy="true"
                aria-label="Carregando atualizações registradas"
              />
            ) : (
              <div className="cs-display text-[22px] leading-tight font-semibold text-[var(--text-primary)]">
                {String(report.counts.updatesTotal)}
              </div>
            )}
            <div className="text-[11px] text-[var(--text-muted)]">Windows Update Agent / HotFixes</div>
          </div>
          <div className="space-y-1">
            <div className="text-xs text-[var(--text-secondary)]">Falhas de instalação</div>
            {loading || !report ? (
              <div
                className="h-[26px] w-14 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] animate-pulse"
                aria-busy="true"
                aria-label="Carregando falhas de instalação"
              />
            ) : (
              <div
                className={`cs-display text-[22px] leading-tight font-semibold ${
                  report.counts.updatesFailed > 0 ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'
                }`}
              >
                {String(report.counts.updatesFailed)}
              </div>
            )}
            <div className="text-[11px] text-[var(--text-muted)]">ResultCode = Failed</div>
          </div>
          <div className="space-y-1">
            <div className="text-xs text-[var(--text-secondary)]">Drivers inventariados</div>
            {loading || !report ? (
              <div
                className="h-[26px] w-14 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] animate-pulse"
                aria-busy="true"
                aria-label="Carregando drivers inventariados"
              />
            ) : (
              <div className="cs-display text-[22px] leading-tight font-semibold text-[var(--text-primary)]">
                {String(report.counts.driversTotal)}
              </div>
            )}
            <div className="text-[11px] text-[var(--text-muted)]">Win32_PnPSignedDriver</div>
          </div>
          <div className="space-y-1">
            <div className="text-xs text-[var(--text-secondary)]">Proximidades com falhas</div>
            {loading || !report ? (
              <div
                className="h-[26px] w-14 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] animate-pulse"
                aria-busy="true"
                aria-label="Carregando proximidades com falhas"
              />
            ) : (
              <div
                className={`cs-display text-[22px] leading-tight font-semibold ${
                  report.counts.proximitiesTotal > 0 ? 'text-[var(--warn)]' : 'text-[var(--text-primary)]'
                }`}
              >
                {String(report.counts.proximitiesTotal)}
              </div>
            )}
            <div className="text-[11px] text-[var(--text-muted)]">Janela de 72h pós-instalação</div>
          </div>
        </div>
      </Panel>

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      {/* Status das fontes */}
      {report && report.sources.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {report.sources.map((s, idx) => (
            <Panel key={idx}>
              <div className="text-xs flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-[var(--text-primary)] truncate">{s.name}</div>
                  {s.detail && <div className="text-[11px] text-[var(--text-muted)] truncate">{s.detail}</div>}
                </div>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium shrink-0 ${
                    s.status === 'ok'
                      ? 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]'
                      : 'bg-[var(--risk-moderate-bg)] text-[var(--risk-moderate)]'
                  }`}
                >
                  {s.status === 'ok' ? `${s.itemsRead} itens` : 'Indisponível'}
                </span>
              </div>
            </Panel>
          ))}
        </div>
      )}

      {/* Proximidade temporal entre atualizações e falhas */}
      {report && report.proximities.length > 0 && (
        <Panel
          title="Proximidade temporal entre atualizações e falhas (não comprova causa)"
          padded={false}
        >
          <List>
            {report.proximities.slice(0, 10).map((p) => (
              <ListRow key={p.id}>
                <div className="flex-1 min-w-0 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--warn)]">
                      <Clock className="w-3.5 h-3.5" />
                      Proximidade temporal (+{p.deltaHours}h após instalação)
                    </span>
                    <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
                      {formatDateTime(p.updateTime)} → {formatDateTime(p.failureTime)}
                    </span>
                  </div>
                  <div className="text-[var(--text-primary)]">
                    Atualização <strong>{p.updateKb ? `${p.updateKb} — ` : ''}{p.updateTitle}</strong> seguida de{' '}
                    <strong>{p.failureSummary}</strong>.
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">{p.note}</div>
                </div>
              </ListRow>
            ))}
          </List>
        </Panel>
      )}

      {/* Alternador Atualizações vs Drivers */}
      <Panel>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <SegmentedControl
            label="Exibição"
            value={section}
            onChange={(val) => setSection(val as 'updates' | 'drivers')}
            options={[
              { value: 'updates', label: 'Atualizações', count: !loading && report ? filteredUpdates.length : undefined },
              { value: 'drivers', label: 'Drivers', count: !loading && report ? filteredDrivers.length : undefined }
            ]}
          />

          <div className="flex flex-wrap items-end gap-2">
            {section === 'updates' ? (
              <>
                <div className="w-44">
                  <Select
                    label="Resultado"
                    value={resultFilter}
                    onChange={(e) => setResultFilter(e.target.value as UpdateInstallResult | 'all')}
                    options={[
                      { value: 'all', label: 'Todos os resultados' },
                      { value: 'succeeded', label: 'Instaladas' },
                      { value: 'failed', label: 'Falhas' },
                      { value: 'aborted', label: 'Canceladas' }
                    ]}
                  />
                </div>
                <div className="w-56">
                  <TextField
                    label="Buscar"
                    value={updateSearch}
                    onChange={(e) => setUpdateSearch(e.target.value)}
                    placeholder="KB ou título…"
                  />
                </div>
              </>
            ) : (
              <>
                <div className="w-48">
                  <Select
                    label="Classe"
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
                    options={[
                      { value: 'all', label: 'Todas as classes' },
                      ...driverClasses.map((c) => ({ value: c, label: c }))
                    ]}
                  />
                </div>
                <div className="w-60">
                  <TextField
                    label="Buscar"
                    value={driverSearch}
                    onChange={(e) => setDriverSearch(e.target.value)}
                    placeholder="Dispositivo, fabricante ou versão…"
                  />
                </div>
              </>
            )}

            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void load()}
            >
              {loading ? 'Atualizando…' : 'Atualizar'}
            </Button>
          </div>
        </div>
      </Panel>

      {/* Lista de atualizações ou tabela de drivers + comparação */}
      {section === 'updates' ? (
        <Panel padded={false}>
          {filteredUpdates.length > 0 ? (
            <List>
              {filteredUpdates.map((u) => {
                const st = RESULT_BADGE[u.result];
                return (
                  <ListRow key={u.uid}>
                    <div className="min-w-0 space-y-1 flex-1 text-xs">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium ${st.className}`}
                        >
                          {st.label}
                        </span>
                        {u.kb && (
                          <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] mono-num text-[11px] font-semibold">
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
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={<ExternalLink className="w-3.5 h-3.5" />}
                        onClick={() => void window.coreshift.app.openExternal(u.supportUrl!)}
                      >
                        Página oficial
                      </Button>
                    )}
                  </ListRow>
                );
              })}
            </List>
          ) : (
            <div className="p-4">
              <EmptyState
                title={loading ? 'Consultando histórico de atualizações…' : 'Nenhuma atualização encontrada'}
                description={
                  loading
                    ? 'Lendo o histórico local do Windows Update Agent.'
                    : 'Ajuste os filtros ou atualize o inventário para recarregar.'
                }
                actionLabel={!loading ? 'Atualizar' : undefined}
                onAction={!loading ? () => void load() : undefined}
              />
            </div>
          )}
        </Panel>
      ) : (
        <div className="space-y-4">
          {/* Comparação de versões de drivers entre capturas de inventário */}
          {captures.length >= 2 && (
            <Panel
              title="Comparar versões de drivers entre capturas"
              description="Usa as capturas salvas na aba Inventário e mudanças externas."
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-end gap-2">
                  <div className="w-56">
                    <Select
                      label="Base"
                      value={fromId}
                      onChange={(e) => setFromId(e.target.value)}
                      options={captures.map((c) => ({ value: c.id, label: c.label }))}
                    />
                  </div>
                  <div className="w-56">
                    <Select
                      label="Atual"
                      value={toId}
                      onChange={(e) => setToId(e.target.value)}
                      options={captures.map((c) => ({ value: c.id, label: c.label }))}
                    />
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<GitCompare className="w-3.5 h-3.5" />}
                    onClick={() => void handleCompareDrivers()}
                  >
                    Comparar drivers
                  </Button>
                </div>

                {compareError && <Toast tone="danger" message={compareError} onDismiss={() => setCompareError(null)} />}

                {driverComparison?.note && (
                  <div role="status" className="text-xs text-[var(--warn)]">
                    {driverComparison.note}
                  </div>
                )}

                {driverComparison &&
                  (driverComparison.diffs.length === 0 ? (
                    <div
                      className={`text-xs ${driverComparison.coverage === 'full' ? 'text-[var(--ok)]' : 'text-[var(--text-secondary)]'}`}
                    >
                      {driverComparison.coverage === 'full'
                        ? 'Nenhuma alteração de versão de driver entre as capturas selecionadas.'
                        : 'Nenhuma mudança nos drivers das placas de vídeo comparadas.'}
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
                          {driverComparison.diffs.map((d) => (
                            <tr key={d.id} className="border-b border-[var(--border-subtle)] last:border-0">
                              <td className="py-1.5 pr-3 text-[11px]">{d.kind}</td>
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
                  ))}
              </div>
            </Panel>
          )}

          {/* Tabela de drivers */}
          <Panel>
            {filteredDrivers.length > 0 ? (
              <div className="overflow-x-auto">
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
                          {d.infName && (
                            <div className="text-[11px] text-[var(--text-muted)] mono-num">{d.infName}</div>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-[var(--text-secondary)]">{textOrUnavailable(d.deviceClass)}</td>
                        <td className="py-2 pr-3 text-[var(--text-secondary)]">
                          {textOrUnavailable(d.driverProvider ?? d.manufacturer)}
                        </td>
                        <td className="py-2 pr-3 mono-num">{textOrUnavailable(d.driverVersion)}</td>
                        <td className="py-2 pr-3 tabular-nums text-[var(--text-secondary)]">
                          {d.driverDate ? new Date(d.driverDate).toLocaleDateString('pt-BR') : 'Não disponível'}
                        </td>
                        <td className="py-2 text-[11px]">
                          {d.isSigned === null ? '—' : d.isSigned ? 'Sim' : 'Não'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title={loading ? 'Coletando inventário de drivers…' : 'Nenhum driver encontrado'}
                description={
                  loading
                    ? 'Consultando Win32_PnPSignedDriver.'
                    : 'Ajuste os filtros ou atualize o inventário.'
                }
                actionLabel={!loading ? 'Atualizar' : undefined}
                onAction={!loading ? () => void load() : undefined}
              />
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
