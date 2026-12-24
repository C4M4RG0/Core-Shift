import { useEffect, useState } from 'react';
import { copyTextToClipboard } from '@renderer/lib/clipboard';
import {
  AlertTriangle,
  Bell,
  Camera,
  Check,
  Clock,
  Copy,
  Download,
  FileArchive,
  GitCompare,
  Info,
  Layers,
  Loader2,
  Package,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2
} from 'lucide-react';
import type {
  InventoryCaptureSummary,
  InventoryComparisonReport,
  InventoryDiffKind
} from '@shared/types/inventory';
import type {
  ReliabilityCategory,
  ReliabilityExportOptions,
  ReliabilityReport,
  ReliabilitySeverity
} from '@shared/types/reliability';
import { formatDateTime, formatUptime } from '@renderer/lib/format';
import { UpdatesDriversTab } from '@renderer/pages/UpdatesDriversTab';
import { AlertsTab } from '@renderer/pages/AlertsTab';
import { ProtectionsTab } from '@renderer/pages/ProtectionsTab';
import { SupportBundleTab } from '@renderer/pages/SupportBundleTab';
import {
  Button,
  Checkbox,
  EmptyState,
  List,
  ListRow,
  Panel,
  SegmentedControl,
  Select,
  Tabs,
  TextField,
  Toast
} from '@renderer/components/ui';

type DiagnosticsTab = 'reliability' | 'inventory' | 'updates' | 'alerts' | 'protections' | 'support';

export function DiagnosticsPage() {
  const [tab, setTab] = useState<DiagnosticsTab>('reliability');

  return (
    <div className="flex flex-col gap-[var(--space-tabs-to-content)]">
      <Tabs
        ariaLabel="Abas de diagnóstico"
        activeId={tab}
        onChange={(id) => setTab(id as DiagnosticsTab)}
        items={[
          { id: 'reliability', label: 'Central de confiabilidade', icon: <ShieldAlert className="w-3.5 h-3.5" /> },
          { id: 'inventory', label: 'Inventário e mudanças externas', icon: <GitCompare className="w-3.5 h-3.5" /> },
          { id: 'updates', label: 'Atualizações e drivers', icon: <Package className="w-3.5 h-3.5" /> },
          { id: 'alerts', label: 'Alertas locais', icon: <Bell className="w-3.5 h-3.5" /> },
          { id: 'protections', label: 'Proteções do PC', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
          { id: 'support', label: 'Pacote de suporte', icon: <FileArchive className="w-3.5 h-3.5" /> }
        ]}
      />

      {tab === 'reliability' ? (
        <ReliabilityTab />
      ) : tab === 'inventory' ? (
        <InventoryTab />
      ) : tab === 'updates' ? (
        <UpdatesDriversTab />
      ) : tab === 'alerts' ? (
        <AlertsTab />
      ) : tab === 'protections' ? (
        <ProtectionsTab />
      ) : (
        <SupportBundleTab />
      )}
    </div>
  );
}

/* ============================================================================
 * ABA 1 — CENTRAL DE CONFIABILIDADE DO WINDOWS
 * ============================================================================ */

const SEVERITY_BADGE: Record<ReliabilitySeverity, { label: string; className: string }> = {
  critical: { label: 'Crítico', className: 'bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]' },
  error: { label: 'Erro', className: 'bg-[var(--risk-advanced-bg)] text-[var(--risk-advanced)]' },
  warning: { label: 'Aviso', className: 'bg-[var(--risk-moderate-bg)] text-[var(--risk-moderate)]' },
  info: { label: 'Info', className: 'bg-[var(--accent-soft)] text-[var(--accent)]' }
};

function ReliabilityTab() {
  const [days, setDays] = useState<number>(14);
  const [category, setCategory] = useState<ReliabilityCategory | 'all'>('all');
  const [source, setSource] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [viewMode, setViewMode] = useState<'grouped' | 'timeline'>('grouped');

  const [report, setReport] = useState<ReliabilityReport | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Prévia e exportação
  const [exportOpen, setExportOpen] = useState<boolean>(false);
  const [exportOpts, setExportOpts] = useState<ReliabilityExportOptions>({
    includeComputerName: false,
    includeMessages: false,
    includeCorrelations: true,
    includeSourceStatus: true,
    maxGroups: 20
  });
  const [previewText, setPreviewText] = useState<string>('');
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const buildQuery = (overridePage?: number) => ({
    days,
    category,
    source: source === 'all' ? undefined : source,
    search: search.trim() || undefined,
    page: overridePage ?? page,
    pageSize: 20
  });

  const load = async (overridePage?: number) => {
    setLoading(true);
    setError(null);
    try {
      const data = await window.coreshift.reliability.query(buildQuery(overridePage));
      setReport(data);
    } catch {
      setError('Não foi possível consultar os logs de confiabilidade do Windows.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(1);
    setPage(1);
  }, [days, category, source]);

  useEffect(() => {
    if (!exportOpen) return;
    setPreviewLoading(true);
    setSaveMessage(null);
    void window.coreshift.reliability
      .exportPreview(buildQuery(1), exportOpts)
      .then((res) => setPreviewText(res.text))
      .catch(() => setPreviewText('Não foi possível gerar a prévia do resumo.'))
      .finally(() => setPreviewLoading(false));
  }, [exportOpen, exportOpts, days, category, source]);

  const handleCopy = async () => {
    if (!previewText) return;
    const res = await copyTextToClipboard(previewText);
    if (res.ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setSaveMessage(res.error ?? 'Não foi possível copiar o resumo.');
    }
  };

  const handleSave = async () => {
    const res = await window.coreshift.reliability.exportSave(buildQuery(1), exportOpts);
    if (res.saved && res.path) {
      setSaveMessage(`Resumo salvo em: ${res.path}`);
    }
  };

  const totalPages = report ? Math.max(1, Math.ceil(report.totalEvents / report.pageSize)) : 1;

  return (
    <div className="space-y-4">
      {/* Nota epistemológica */}
      <Panel>
        <div className="flex items-start gap-3 text-xs">
          <Info className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <p className="text-[var(--text-secondary)]">
            Os eventos do Windows mostram o que aconteceu e quando. Dois eventos próximos no tempo não provam que um
            causou o outro.
          </p>
        </div>
      </Panel>

      {/* Resumo */}
      <Panel>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="space-y-1">
            <div className="text-xs text-[var(--text-secondary)]">Falhas / travamentos de apps</div>
            {loading || !report ? (
              <div
                className="h-[26px] w-14 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] animate-pulse"
                aria-busy="true"
                aria-label="Carregando falhas de aplicativos"
              />
            ) : (
              <div className="cs-display text-[22px] leading-tight font-semibold text-[var(--text-primary)]">
                {String(report.summaryCounts.appCrash)}
              </div>
            )}
            <div className="text-[11px] text-[var(--text-muted)]">
              Application Error (<span className="mono-num">1000</span>) / Hang (<span className="mono-num">1002</span>)
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-xs text-[var(--text-secondary)]">Reinicializações inesperadas</div>
            {loading || !report ? (
              <div
                className="h-[26px] w-14 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] animate-pulse"
                aria-busy="true"
                aria-label="Carregando reinicializações inesperadas"
              />
            ) : (
              <div
                className={`cs-display text-[22px] leading-tight font-semibold ${
                  report.summaryCounts.unexpectedShutdown > 0
                    ? 'text-[var(--danger)]'
                    : 'text-[var(--text-primary)]'
                }`}
              >
                {String(report.summaryCounts.unexpectedShutdown)}
              </div>
            )}
            <div className="text-[11px] text-[var(--text-muted)]">
              Kernel-Power (<span className="mono-num">41</span>) / EventLog (<span className="mono-num">6008</span>) /
              BugCheck
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-xs text-[var(--text-secondary)]">Hardware e armazenamento</div>
            {loading || !report ? (
              <div
                className="h-[26px] w-14 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] animate-pulse"
                aria-busy="true"
                aria-label="Carregando eventos de hardware e armazenamento"
              />
            ) : (
              <div
                className={`cs-display text-[22px] leading-tight font-semibold ${
                  report.summaryCounts.hardwareStorage > 0 ? 'text-[var(--warn)]' : 'text-[var(--text-primary)]'
                }`}
              >
                {String(report.summaryCounts.hardwareStorage)}
              </div>
            )}
            <div className="text-[11px] text-[var(--text-muted)]">Disk / NTFS / NVMe / AHCI / WHEA</div>
          </div>
          <div className="space-y-1">
            <div className="text-xs text-[var(--text-secondary)]">Fontes consultadas</div>
            {loading || !report ? (
              <div
                className="h-[26px] w-16 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] animate-pulse"
                aria-busy="true"
                aria-label="Carregando fontes consultadas"
              />
            ) : (
              <div className="cs-display text-[22px] leading-tight font-semibold text-[var(--text-primary)]">
                {`${report.sources.filter((s) => s.status === 'ok').length}/${report.sources.length} OK`}
              </div>
            )}
            <div className="text-[11px] text-[var(--text-muted)]">Janela: últimos {days} dia(s)</div>
          </div>
        </div>
      </Panel>

      {/* Filtros e ações */}
      <Panel>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-2.5">
            <SegmentedControl
              label="Período"
              value={String(days)}
              onChange={(val) => setDays(Number(val))}
              options={[1, 7, 14, 30].map((d) => ({ value: String(d), label: `${d}d` }))}
            />

            <div className="w-48">
              <Select
                label="Categoria"
                value={category}
                onChange={(e) => setCategory(e.target.value as ReliabilityCategory | 'all')}
                options={[
                  { value: 'all', label: 'Todas as categorias' },
                  { value: 'app-crash', label: 'Falhas de aplicativo' },
                  { value: 'unexpected-shutdown', label: 'Reinicializações inesperadas' },
                  { value: 'hardware-storage', label: 'Hardware e armazenamento' }
                ]}
              />
            </div>

            <div className="w-52">
              <Select
                label="Origem"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                options={[
                  { value: 'all', label: 'Todas as origens' },
                  ...(report?.availableSources ?? []).map((s) => ({ value: s, label: s }))
                ]}
              />
            </div>

            <div className="w-52">
              <TextField
                label="Buscar"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setPage(1);
                    void load(1);
                  }
                }}
                placeholder="App, ID ou texto…"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-2.5">
            <SegmentedControl
              label="Exibição"
              value={viewMode}
              onChange={(val) => setViewMode(val as 'grouped' | 'timeline')}
              options={[
                {
                  value: 'grouped',
                  label: 'Agrupados',
                  count: !loading && report ? report.totalGroups : undefined
                },
                {
                  value: 'timeline',
                  label: 'Linha do tempo',
                  count: !loading && report ? report.totalEvents : undefined
                }
              ]}
            />

            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void load(page)}
            >
              {loading ? 'Atualizando…' : 'Atualizar'}
            </Button>

            <Button
              variant="primary"
              size="sm"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => setExportOpen((v) => !v)}
            >
              Exportar resumo
            </Button>
          </div>
        </div>
      </Panel>

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      {/* Painel de prévia e exportação */}
      {exportOpen && (
        <Panel
          title="Prévia do resumo para cópia ou exportação"
          description="Escolha quais campos incluir. Nome do computador e mensagens detalhadas ficam ocultos por padrão."
          actions={
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon={copied ? <Check className="w-3.5 h-3.5 text-[var(--ok)]" /> : <Copy className="w-3.5 h-3.5" />}
                onClick={() => void handleCopy()}
              >
                {copied ? 'Copiado' : 'Copiar'}
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={<Download className="w-3.5 h-3.5" />}
                onClick={() => void handleSave()}
              >
                Salvar arquivo…
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setExportOpen(false)}>
                Fechar
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <Checkbox
                label="Incluir nome do computador"
                checked={exportOpts.includeComputerName}
                onChange={(e) => setExportOpts((o) => ({ ...o, includeComputerName: e.target.checked }))}
              />
              <Checkbox
                label="Incluir amostra de mensagens"
                checked={exportOpts.includeMessages}
                onChange={(e) => setExportOpts((o) => ({ ...o, includeMessages: e.target.checked }))}
              />
              <Checkbox
                label="Incluir correlações temporais"
                checked={exportOpts.includeCorrelations}
                onChange={(e) => setExportOpts((o) => ({ ...o, includeCorrelations: e.target.checked }))}
              />
              <Checkbox
                label="Incluir status das fontes"
                checked={exportOpts.includeSourceStatus}
                onChange={(e) => setExportOpts((o) => ({ ...o, includeSourceStatus: e.target.checked }))}
              />
            </div>

            {saveMessage && <Toast tone="safe" message={saveMessage} onDismiss={() => setSaveMessage(null)} />}

            <pre className="p-3 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-[11px] font-mono overflow-auto max-h-60 whitespace-pre-wrap selectable">
              {previewLoading ? 'Gerando prévia…' : previewText}
            </pre>
          </div>
        </Panel>
      )}

      {/* Status das fontes */}
      {report && report.sources.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {report.sources.map((s, idx) => (
            <Panel key={idx}>
              <div className="text-xs flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-[var(--text-primary)] truncate">{s.logName}</div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate" title={s.detail ?? s.description}>
                    {s.detail ?? s.description}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium shrink-0 ${
                    s.status === 'ok'
                      ? 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]'
                      : 'bg-[var(--risk-moderate-bg)] text-[var(--risk-moderate)]'
                  }`}
                >
                  {s.status === 'ok'
                    ? `${s.eventsRead} ev.`
                    : s.status === 'access-denied'
                      ? 'Sem permissão'
                      : 'Indisponível'}
                </span>
              </div>
            </Panel>
          ))}
        </div>
      )}

      {/* Correlações temporais */}
      {report && report.correlations.length > 0 && (
        <Panel title="Correlações temporais observadas (não comprovam causa)" padded={false}>
          <List>
            {report.correlations.map((c) => (
              <ListRow key={c.id}>
                <div className="flex-1 min-w-0 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--warn)]">
                      <Clock className="w-3.5 h-3.5" />
                      {c.label}
                    </span>
                    <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
                      {formatDateTime(c.anchorTime)}
                    </span>
                  </div>
                  <div className="text-[var(--text-primary)]">
                    <strong>{c.relatedSummary}</strong> ocorreu próximo a <strong>{c.anchorSummary}</strong>.
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">{c.note}</div>
                </div>
              </ListRow>
            ))}
          </List>
        </Panel>
      )}

      {/* Lista agrupada ou linha do tempo paginada */}
      {viewMode === 'grouped' ? (
        <Panel padded={false}>
          {report && report.groups.length > 0 ? (
            <List>
              {report.groups.map((g) => {
                const sev = SEVERITY_BADGE[g.severity];
                return (
                  <ListRow key={g.groupKey}>
                    <div className="flex-1 min-w-0 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium ${sev.className}`}
                          >
                            {sev.label}
                          </span>
                          <span className="font-semibold text-sm text-[var(--text-primary)]">{g.summary}</span>
                          <span className="px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] tabular-nums text-[11px]">
                            {g.count}x
                          </span>
                        </div>
                        <span className="mono-num text-[11px] text-[var(--text-muted)]">
                          {g.logName} • {g.source} • ID {g.eventId}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[var(--text-secondary)]">
                        <div>
                          <span className="text-[11px] text-[var(--text-muted)] block">Fato observado</span>
                          {g.epistemology.observation}
                        </div>
                        <div>
                          <span className="text-[11px] text-[var(--text-muted)] block">
                            Status de causalidade (
                            {g.epistemology.causeStatus === 'unknown' ? 'Causa desconhecida' : 'Requer investigação'})
                          </span>
                          {g.epistemology.causeNote}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] pt-1 border-t border-[var(--border-subtle)]">
                        <span>Primeira ocorrência: {formatDateTime(g.firstSeen)}</span>
                        <span>Última ocorrência: {formatDateTime(g.lastSeen)}</span>
                      </div>
                    </div>
                  </ListRow>
                );
              })}
            </List>
          ) : loading ? (
            <div className="py-10 px-4 flex flex-col items-center justify-center gap-2.5 text-center" aria-busy="true">
              <Loader2 className="w-5 h-5 text-[var(--accent)] animate-spin" aria-hidden="true" />
              <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                Lendo os logs de eventos do Windows…
              </div>
            </div>
          ) : (
            <div className="p-4">
              <EmptyState
                title={`Nenhum evento nos últimos ${days} ${days === 1 ? 'dia' : 'dias'}`}
                description="Nenhum registro de falha corresponde aos filtros selecionados."
                actionLabel={days < 30 ? 'Ampliar para 30 dias' : 'Atualizar'}
                onAction={() => {
                  if (days < 30) {
                    setDays(30);
                  } else {
                    void load(1);
                  }
                }}
              />
            </div>
          )}
        </Panel>
      ) : (
        <Panel padded={false}>
          {report && report.events.length > 0 ? (
            <div>
              <List>
                {report.events.map((ev) => {
                  const sev = SEVERITY_BADGE[ev.severity];
                  return (
                    <ListRow key={ev.uid}>
                      <div className="flex-1 min-w-0 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium ${sev.className}`}
                            >
                              {sev.label}
                            </span>
                            <span className="font-semibold text-[var(--text-primary)]">{ev.summary}</span>
                          </div>
                          <span className="mono-num text-[11px] text-[var(--text-muted)]">
                            {formatDateTime(ev.timeCreated)} • {ev.source} (ID {ev.eventId})
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)]">{ev.epistemology.causeNote}</div>
                        {ev.message && (
                          <div className="text-[11px] font-mono text-[var(--text-muted)] bg-[var(--bg-base)] p-2 rounded selectable break-words">
                            {ev.message}
                          </div>
                        )}
                      </div>
                    </ListRow>
                  );
                })}
              </List>

              <div className="flex items-center justify-between px-4 py-3 border-t border-[var(--border-subtle)] text-xs">
                <span className="text-[var(--text-muted)]">
                  Página {report.page} de {totalPages} ({report.totalEvents} eventos)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page <= 1 || loading}
                    onClick={() => {
                      const next = Math.max(1, page - 1);
                      setPage(next);
                      void load(next);
                    }}
                  >
                    Anterior
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page >= totalPages || loading}
                    onClick={() => {
                      const next = Math.min(totalPages, page + 1);
                      setPage(next);
                      void load(next);
                    }}
                  >
                    Próxima
                  </Button>
                </div>
              </div>
            </div>
          ) : loading ? (
            <div className="py-10 px-4 flex flex-col items-center justify-center gap-2.5 text-center" aria-busy="true">
              <Loader2 className="w-5 h-5 text-[var(--accent)] animate-spin" aria-hidden="true" />
              <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                Lendo os logs de eventos do Windows…
              </div>
            </div>
          ) : (
            <div className="p-4">
              <EmptyState
                title={`Nenhum evento nos últimos ${days} ${days === 1 ? 'dia' : 'dias'}`}
                description="Altere o período ou os filtros para consultar outros registros."
                actionLabel={days < 30 ? 'Ampliar para 30 dias' : undefined}
                onAction={days < 30 ? () => setDays(30) : undefined}
              />
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}

/* ============================================================================
 * ABA 2 — INVENTÁRIO DO PC E DETECÇÃO DE MUDANÇAS EXTERNAS
 * ============================================================================ */

const DIFF_BADGE: Record<InventoryDiffKind, { label: string; className: string }> = {
  changed: { label: 'Alterado', className: 'bg-[var(--accent-soft)] text-[var(--accent)]' },
  added: { label: 'Adicionado', className: 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]' },
  removed: { label: 'Removido', className: 'bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]' },
  unverified: { label: 'Leitura parcial', className: 'bg-[var(--risk-moderate-bg)] text-[var(--risk-moderate)]' }
};

function InventoryTab() {
  const [captures, setCaptures] = useState<InventoryCaptureSummary[]>([]);
  const [label, setLabel] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [fromId, setFromId] = useState<string>('');
  const [toId, setToId] = useState<string>('');
  const [comparison, setComparison] = useState<InventoryComparisonReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCaptures = async (autoCompare = true) => {
    setError(null);
    try {
      const list = await window.coreshift.inventory.list(50);
      setCaptures(list);
      if (autoCompare && list.length >= 2) {
        const newest = list[0]!.id;
        const previous = list[1]!.id;
        setFromId(previous);
        setToId(newest);
        const diff = await window.coreshift.inventory.compare(previous, newest);
        setComparison(diff);
      } else if (list.length < 2) {
        setComparison(null);
      }
    } catch {
      setError('Não foi possível carregar as capturas de inventário.');
    }
  };

  useEffect(() => {
    void loadCaptures(true);
  }, []);

  const handleCapture = async () => {
    setCapturing(true);
    setError(null);
    try {
      await window.coreshift.inventory.capture(label.trim() || undefined);
      setLabel('');
      await loadCaptures(true);
    } catch {
      setError('Não foi possível registrar uma nova captura de inventário.');
    } finally {
      setCapturing(false);
    }
  };

  const handleCompare = async () => {
    if (!fromId || !toId) return;
    setError(null);
    try {
      const diff = await window.coreshift.inventory.compare(fromId, toId);
      setComparison(diff);
    } catch {
      setError('Não foi possível comparar as capturas selecionadas.');
    }
  };

  const handleDelete = async (id: string) => {
    await window.coreshift.inventory.remove(id);
    await loadCaptures(true);
  };

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex items-start gap-3 text-xs">
          <Layers className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
          <div className="text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)]">Inventário independente dos snapshots de reversão:</strong>{' '}
            capturas manuais registram edição/build do Windows, volumes, monitores, plano de energia, GPUs/drivers e
            discos físicos. Se alguma fonte falhar durante a coleta, a seção é marcada como <em>leitura parcial</em> e
            nunca como remoção em massa.
          </div>
        </div>
      </Panel>

      {/* Nova captura manual */}
      <Panel>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-end gap-2 flex-1 min-w-[260px]">
            <div className="flex-1">
              <TextField
                label="Rótulo da captura (opcional)"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Ex.: Antes de atualizar driver de vídeo"
              />
            </div>
            <Button
              variant="primary"
              size="sm"
              loading={capturing}
              icon={<Camera className="w-3.5 h-3.5" />}
              onClick={() => void handleCapture()}
            >
              {capturing ? 'Capturando…' : 'Nova captura manual'}
            </Button>
          </div>

          {captures.length >= 2 && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-52">
                <Select
                  label="Base"
                  value={fromId}
                  onChange={(e) => setFromId(e.target.value)}
                  options={captures.map((c) => ({ value: c.id, label: c.label }))}
                />
              </div>
              <div className="w-52">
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
                onClick={() => void handleCompare()}
              >
                Comparar
              </Button>
            </div>
          )}
        </div>
      </Panel>

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      {/* Resultado da comparação */}
      {comparison && (
        <Panel
          title="Comparação entre capturas"
          description={`Intervalo entre observações: ${formatUptime(Math.floor(comparison.intervalMs / 1000))} (${formatDateTime(comparison.fromCapture.capturedAt)} → ${formatDateTime(comparison.toCapture.capturedAt)})`}
          actions={
            <div className="flex items-center gap-2 text-xs tabular-nums text-[var(--text-secondary)]">
              <span>Alterados: {comparison.counts.changed}</span>
              <span>•</span>
              <span>Adicionados: {comparison.counts.added}</span>
              <span>•</span>
              <span>Removidos: {comparison.counts.removed}</span>
              {comparison.counts.unverified > 0 && (
                <>
                  <span>•</span>
                  <span className="text-[var(--warn)]">Parciais: {comparison.counts.unverified}</span>
                </>
              )}
            </div>
          }
        >
          <div className="space-y-3">
            {comparison.unverifiedSections.length > 0 && (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--warn)] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong>Atenção — leitura parcial detectada:</strong>{' '}
                  {comparison.unverifiedSections.map((u) => `${u.sectionLabel} (${u.reason})`).join('; ')}
                </div>
              </div>
            )}

            {comparison.changes.length === 0 ? (
              <div className="text-xs text-[var(--ok)] py-2">
                Nenhuma mudança detectada entre as duas capturas selecionadas.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                      <th className="py-2 pr-3 font-medium">Tipo</th>
                      <th className="py-2 pr-3 font-medium">Seção / Item</th>
                      <th className="py-2 pr-3 font-medium">Anterior</th>
                      <th className="py-2 pr-3 font-medium">Atual</th>
                      <th className="py-2 pr-3 font-medium">Origem & Observação</th>
                      <th className="py-2 font-medium">Atribuição</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.changes.map((c) => {
                      const st = DIFF_BADGE[c.kind];
                      return (
                        <tr key={c.id} className="border-b border-[var(--border-subtle)] last:border-0 align-top">
                          <td className="py-2 pr-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium whitespace-nowrap ${st.className}`}
                            >
                              {st.label}
                            </span>
                          </td>
                          <td className="py-2 pr-3">
                            <div className="font-medium text-[var(--text-primary)]">{c.entity}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {c.sectionLabel} • {c.field}
                            </div>
                          </td>
                          <td className="py-2 pr-3 mono-num text-[var(--text-secondary)]">
                            {c.previousValue ?? '—'}
                          </td>
                          <td className="py-2 pr-3 mono-num text-[var(--text-primary)]">
                            {c.currentValue ?? '—'}
                          </td>
                          <td className="py-2 pr-3 text-[11px] text-[var(--text-secondary)]">
                            <div>{c.source}</div>
                            <div className="tabular-nums text-[var(--text-muted)]">{formatDateTime(c.observedAt)}</div>
                          </td>
                          <td className="py-2 text-[11px]" title={c.attributionNote}>
                            {c.attribution === 'coreshift-operation' ? 'CoreShift' : 'Externa'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Panel>
      )}

      {/* Lista de capturas armazenadas */}
      <Panel title={`Capturas de inventário salvas (${captures.length})`} padded={false}>
        {captures.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title="Nenhuma captura registrada ainda"
              description="Crie uma captura manual para estabelecer uma linha de base e detectar mudanças futuras."
              actionLabel="Nova captura manual"
              onAction={() => void handleCapture()}
            />
          </div>
        ) : (
          <List>
            {captures.map((c) => (
              <ListRow key={c.id}>
                <div className="min-w-0 space-y-0.5 flex-1 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-[var(--text-primary)]">{c.label}</span>
                    {c.partialRead && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium bg-[var(--risk-moderate-bg)] text-[var(--risk-moderate)]">
                        Leitura parcial ({c.warningCount} aviso(s))
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    {formatDateTime(c.capturedAt)} • {c.osLabel} • {c.volumeCount} vol. • {c.displayCount} mon. •{' '}
                    {c.gpuCount} GPU(s) • Plano: {c.powerPlanName ?? 'Não disponível'}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Trash2 className="w-3.5 h-3.5 text-[var(--danger)]" />}
                  onClick={() => void handleDelete(c.id)}
                >
                  Excluir
                </Button>
              </ListRow>
            ))}
          </List>
        )}
      </Panel>
    </div>
  );
}
