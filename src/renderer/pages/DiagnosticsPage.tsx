import { useEffect, useState } from 'react';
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
import { MetricCard } from '@renderer/components/MetricCard';
import { formatDateTime, formatUptime } from '@renderer/lib/format';
import { UpdatesDriversTab } from '@renderer/pages/UpdatesDriversTab';
import { AlertsTab } from '@renderer/pages/AlertsTab';
import { ProtectionsTab } from '@renderer/pages/ProtectionsTab';
import { SupportBundleTab } from '@renderer/pages/SupportBundleTab';

type DiagnosticsTab = 'reliability' | 'inventory' | 'updates' | 'alerts' | 'protections' | 'support';

export function DiagnosticsPage() {
  const [tab, setTab] = useState<DiagnosticsTab>('reliability');

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {/* Seletor de abas do módulo Diagnóstico */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="inline-flex rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-1 gap-1">
          <button
            type="button"
            onClick={() => setTab('reliability')}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors"
            style={{
              backgroundColor: tab === 'reliability' ? 'var(--accent-soft)' : 'transparent',
              color: tab === 'reliability' ? 'var(--accent)' : 'var(--text-secondary)',
              border: tab === 'reliability' ? '1px solid var(--accent-border)' : '1px solid transparent'
            }}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Central de confiabilidade
          </button>
          <button
            type="button"
            onClick={() => setTab('inventory')}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors"
            style={{
              backgroundColor: tab === 'inventory' ? 'var(--accent-soft)' : 'transparent',
              color: tab === 'inventory' ? 'var(--accent)' : 'var(--text-secondary)',
              border: tab === 'inventory' ? '1px solid var(--accent-border)' : '1px solid transparent'
            }}
          >
            <GitCompare className="w-3.5 h-3.5" />
            Inventário e mudanças externas
          </button>
          <button
            type="button"
            onClick={() => setTab('updates')}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors"
            style={{
              backgroundColor: tab === 'updates' ? 'var(--accent-soft)' : 'transparent',
              color: tab === 'updates' ? 'var(--accent)' : 'var(--text-secondary)',
              border: tab === 'updates' ? '1px solid var(--accent-border)' : '1px solid transparent'
            }}
          >
            <Package className="w-3.5 h-3.5" />
            Atualizações e drivers
          </button>
          <button
            type="button"
            onClick={() => setTab('alerts')}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors"
            style={{
              backgroundColor: tab === 'alerts' ? 'var(--accent-soft)' : 'transparent',
              color: tab === 'alerts' ? 'var(--accent)' : 'var(--text-secondary)',
              border: tab === 'alerts' ? '1px solid var(--accent-border)' : '1px solid transparent'
            }}
          >
            <Bell className="w-3.5 h-3.5" />
            Alertas locais
          </button>
          <button
            type="button"
            onClick={() => setTab('protections')}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors"
            style={{
              backgroundColor: tab === 'protections' ? 'var(--accent-soft)' : 'transparent',
              color: tab === 'protections' ? 'var(--accent)' : 'var(--text-secondary)',
              border: tab === 'protections' ? '1px solid var(--accent-border)' : '1px solid transparent'
            }}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Proteções do PC
          </button>
          <button
            type="button"
            onClick={() => setTab('support')}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors"
            style={{
              backgroundColor: tab === 'support' ? 'var(--accent-soft)' : 'transparent',
              color: tab === 'support' ? 'var(--accent)' : 'var(--text-secondary)',
              border: tab === 'support' ? '1px solid var(--accent-border)' : '1px solid transparent'
            }}
          >
            <FileArchive className="w-3.5 h-3.5" />
            Pacote de suporte
          </button>
        </div>

        <span className="text-[11px] text-[var(--text-muted)]">
          Operação 100% em modo de leitura • Sem alterações no Windows
        </span>
      </div>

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

const SEVERITY_STYLE: Record<ReliabilitySeverity, { label: string; bg: string; color: string }> = {
  critical: { label: 'Crítico', bg: 'rgba(244, 63, 94, 0.16)', color: '#f43f5e' },
  error: { label: 'Erro', bg: 'rgba(249, 115, 22, 0.16)', color: '#fb923c' },
  warning: { label: 'Aviso', bg: 'rgba(245, 165, 36, 0.16)', color: '#f5a524' },
  info: { label: 'Info', bg: 'rgba(79, 140, 255, 0.14)', color: '#4f8cff' }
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
      .catch((err) => setPreviewText(`Erro ao gerar prévia: ${String(err)}`))
      .finally(() => setPreviewLoading(false));
  }, [exportOpen, exportOpts, days, category, source]);

  const handleCopy = async () => {
    if (!previewText) return;
    await navigator.clipboard.writeText(previewText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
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
      <div
        className="card p-3.5 flex items-start gap-3 text-xs"
        style={{ borderColor: 'var(--accent-border)', backgroundColor: 'var(--accent-soft)' }}
      >
        <Info className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
        <div className="text-[var(--text-secondary)]">
          <strong className="text-[var(--text-primary)]">Fato observado vs. causa:</strong> eventos do Log do Windows
          (como <code>Kernel-Power 41</code> ou <code>Application Error 1000</code>) comprovam o que ocorreu e quando,
          mas proximidade temporal entre dois eventos <strong>não comprova causalidade</strong>.
        </div>
      </div>

      {/* Resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <MetricCard
          label="Falhas / travamentos de apps"
          value={report ? String(report.summaryCounts.appCrash) : '…'}
          sublabel="Application Error (1000) / Hang (1002)"
        />
        <MetricCard
          label="Reinicializações inesperadas"
          value={report ? String(report.summaryCounts.unexpectedShutdown) : '…'}
          sublabel="Kernel-Power (41) / EventLog (6008) / BugCheck"
          accentColor="#f43f5e"
        />
        <MetricCard
          label="Hardware e armazenamento"
          value={report ? String(report.summaryCounts.hardwareStorage) : '…'}
          sublabel="Disk / NTFS / NVMe / AHCI / WHEA"
          accentColor="#f5a524"
        />
        <MetricCard
          label="Fontes consultadas"
          value={
            report
              ? `${report.sources.filter((s) => s.status === 'ok').length}/${report.sources.length} OK`
              : '…'
          }
          sublabel={`Janela: últimos ${days} dia(s)`}
        />
      </div>

      {/* Filtros e ações */}
      <div className="card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-0.5 text-xs">
            {[1, 7, 14, 30].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className="px-2.5 py-1 rounded-md mono-num cursor-pointer"
                style={{
                  backgroundColor: days === d ? 'var(--accent-soft)' : 'transparent',
                  color: days === d ? 'var(--accent)' : 'var(--text-secondary)'
                }}
              >
                {d}d
              </button>
            ))}
          </div>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as ReliabilityCategory | 'all')}
            className="px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
          >
            <option value="all">Todas as categorias</option>
            <option value="app-crash">Falhas de aplicativo</option>
            <option value="unexpected-shutdown">Reinicializações inesperadas</option>
            <option value="hardware-storage">Hardware e armazenamento</option>
          </select>

          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] max-w-52"
          >
            <option value="all">Todas as origens</option>
            {(report?.availableSources ?? []).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                void load(1);
              }
            }}
            placeholder="Buscar app, ID ou texto…"
            className="px-3 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] outline-none focus:border-[var(--accent)] w-48"
          />
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('grouped')}
              className="px-2.5 py-1 rounded-md cursor-pointer"
              style={{
                backgroundColor: viewMode === 'grouped' ? 'var(--accent-soft)' : 'transparent',
                color: viewMode === 'grouped' ? 'var(--accent)' : 'var(--text-secondary)'
              }}
            >
              Agrupados ({report?.totalGroups ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className="px-2.5 py-1 rounded-md cursor-pointer"
              style={{
                backgroundColor: viewMode === 'timeline' ? 'var(--accent-soft)' : 'transparent',
                color: viewMode === 'timeline' ? 'var(--accent)' : 'var(--text-secondary)'
              }}
            >
              Linha do tempo ({report?.totalEvents ?? 0})
            </button>
          </div>

          <button
            type="button"
            onClick={() => void load(page)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>

          <button
            type="button"
            onClick={() => setExportOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#061210] cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Download className="w-3.5 h-3.5" />
            Exportar resumo
          </button>
        </div>
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      {/* Painel de prévia e exportação */}
      {exportOpen && (
        <div className="card p-4 space-y-3 border-[var(--accent-border)]">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-semibold">Prévia do resumo para cópia ou exportação</h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Escolha quais campos incluir. Nome do computador e mensagens detalhadas ficam ocultos por padrão.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[var(--ok)]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copiado' : 'Copiar'}
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#061210] cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <Download className="w-3.5 h-3.5" />
                Salvar arquivo…
              </button>
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                className="px-2.5 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={exportOpts.includeComputerName}
                onChange={(e) => setExportOpts((o) => ({ ...o, includeComputerName: e.target.checked }))}
              />
              Incluir nome do computador
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={exportOpts.includeMessages}
                onChange={(e) => setExportOpts((o) => ({ ...o, includeMessages: e.target.checked }))}
              />
              Incluir amostra de mensagens
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={exportOpts.includeCorrelations}
                onChange={(e) => setExportOpts((o) => ({ ...o, includeCorrelations: e.target.checked }))}
              />
              Incluir correlações temporais
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={exportOpts.includeSourceStatus}
                onChange={(e) => setExportOpts((o) => ({ ...o, includeSourceStatus: e.target.checked }))}
              />
              Incluir status das fontes
            </label>
          </div>

          {saveMessage && <div className="text-xs text-[var(--ok)]">{saveMessage}</div>}

          <pre className="p-3 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-[11px] font-mono overflow-auto max-h-60 whitespace-pre-wrap selectable">
            {previewLoading ? 'Gerando prévia…' : previewText}
          </pre>
        </div>
      )}

      {/* Status das fontes */}
      {report && report.sources.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {report.sources.map((s, idx) => (
            <div key={idx} className="card px-3.5 py-2.5 text-xs flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium truncate">{s.logName}</div>
                <div className="text-[11px] text-[var(--text-muted)] truncate" title={s.detail ?? s.description}>
                  {s.detail ?? s.description}
                </div>
              </div>
              <span
                className="px-2 py-0.5 rounded-full text-[11px] shrink-0"
                style={{
                  backgroundColor: s.status === 'ok' ? 'rgba(52,211,153,0.14)' : 'rgba(245,165,36,0.16)',
                  color: s.status === 'ok' ? '#34d399' : '#f5a524'
                }}
              >
                {s.status === 'ok'
                  ? `${s.eventsRead} ev.`
                  : s.status === 'access-denied'
                    ? 'Sem permissão'
                    : 'Indisponível'}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Correlações temporais */}
      {report && report.correlations.length > 0 && (
        <div className="card p-4 space-y-2.5 border-[var(--warn)]/40">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Clock className="w-4 h-4 text-[var(--warn)]" />
            Correlações temporais observadas (não comprovam causa)
          </div>
          <div className="space-y-2">
            {report.correlations.map((c) => (
              <div key={c.id} className="card-elevated p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-medium text-[var(--warn)]">{c.label}</span>
                  <span className="mono-num text-[11px] text-[var(--text-muted)]">
                    {formatDateTime(c.anchorTime)}
                  </span>
                </div>
                <div>
                  <strong>{c.relatedSummary}</strong> ocorreu próximo a <strong>{c.anchorSummary}</strong>.
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">{c.note}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Lista agrupada ou linha do tempo paginada */}
      {viewMode === 'grouped' ? (
        <div className="space-y-2.5">
          {report && report.groups.length > 0 ? (
            report.groups.map((g) => {
              const sev = SEVERITY_STYLE[g.severity];
              return (
                <div key={g.groupKey} className="card p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="px-2 py-0.5 rounded-full text-[11px] font-medium"
                        style={{ backgroundColor: sev.bg, color: sev.color }}
                      >
                        {sev.label}
                      </span>
                      <span className="font-semibold text-sm">{g.summary}</span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] mono-num text-[11px]">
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
                        Status de causalidade ({g.epistemology.causeStatus === 'unknown' ? 'Causa desconhecida' : 'Requer investigação'})
                      </span>
                      {g.epistemology.causeNote}
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] pt-1 border-t border-[var(--border-subtle)]">
                    <span>Primeira ocorrência: {formatDateTime(g.firstSeen)}</span>
                    <span>Última ocorrência: {formatDateTime(g.lastSeen)}</span>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="card p-6 text-center text-xs text-[var(--text-muted)]">
              {loading
                ? 'Consultando logs de eventos do Windows…'
                : 'Nenhum evento de falha encontrado no período e filtros selecionados.'}
            </div>
          )}
        </div>
      ) : (
        <div className="card p-4 space-y-3">
          {report && report.events.length > 0 ? (
            <>
              <div className="space-y-2">
                {report.events.map((ev) => {
                  const sev = SEVERITY_STYLE[ev.severity];
                  return (
                    <div key={ev.uid} className="card-elevated p-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <span
                            className="px-2 py-0.5 rounded-full text-[10px] font-medium"
                            style={{ backgroundColor: sev.bg, color: sev.color }}
                          >
                            {sev.label}
                          </span>
                          <span className="font-semibold">{ev.summary}</span>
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
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)] text-xs">
                <span className="text-[var(--text-muted)]">
                  Página {report.page} de {totalPages} ({report.totalEvents} eventos)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1 || loading}
                    onClick={() => {
                      const next = Math.max(1, page - 1);
                      setPage(next);
                      void load(next);
                    }}
                    className="px-3 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] disabled:opacity-40 cursor-pointer"
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages || loading}
                    onClick={() => {
                      const next = Math.min(totalPages, page + 1);
                      setPage(next);
                      void load(next);
                    }}
                    className="px-3 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] disabled:opacity-40 cursor-pointer"
                  >
                    Próxima
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="text-center text-xs text-[var(--text-muted)] py-4">
              {loading ? 'Carregando linha do tempo…' : 'Nenhum evento nesta página.'}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * ABA 2 — INVENTÁRIO DO PC E DETECÇÃO DE MUDANÇAS EXTERNAS
 * ============================================================================ */

const DIFF_STYLE: Record<InventoryDiffKind, { label: string; bg: string; color: string }> = {
  changed: { label: 'Alterado', bg: 'rgba(79, 140, 255, 0.15)', color: '#4f8cff' },
  added: { label: 'Adicionado', bg: 'rgba(52, 211, 153, 0.15)', color: '#34d399' },
  removed: { label: 'Removido', bg: 'rgba(244, 63, 94, 0.15)', color: '#f43f5e' },
  unverified: { label: 'Leitura parcial', bg: 'rgba(245, 165, 36, 0.16)', color: '#f5a524' }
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async (id: string) => {
    await window.coreshift.inventory.remove(id);
    await loadCaptures(true);
  };

  return (
    <div className="space-y-4">
      <div
        className="card p-3.5 flex items-start gap-3 text-xs"
        style={{ borderColor: 'var(--accent-border)', backgroundColor: 'var(--accent-soft)' }}
      >
        <Layers className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
        <div className="text-[var(--text-secondary)]">
          <strong className="text-[var(--text-primary)]">Inventário independente dos snapshots de reversão:</strong>{' '}
          capturas manuais registram edição/build do Windows, volumes, monitores, plano de energia, GPUs/drivers e
          discos físicos. Se alguma fonte falhar durante a coleta, a seção é marcada como <em>leitura parcial</em> e
          nunca como remoção em massa.
        </div>
      </div>

      {/* Nova captura manual */}
      <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[260px]">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Rótulo opcional (ex.: Antes de atualizar driver de vídeo)"
            className="flex-1 px-3 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            onClick={() => void handleCapture()}
            disabled={capturing}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium text-[#061210] cursor-pointer disabled:opacity-50 shrink-0"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Camera className="w-3.5 h-3.5" />
            {capturing ? 'Capturando…' : 'Nova captura manual'}
          </button>
        </div>

        {captures.length >= 2 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={fromId}
              onChange={(e) => setFromId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] max-w-52"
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
              className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] max-w-52"
            >
              {captures.map((c) => (
                <option key={c.id} value={c.id}>
                  Atual: {c.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void handleCompare()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              <GitCompare className="w-3.5 h-3.5" />
              Comparar
            </button>
          </div>
        )}
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      {/* Resultado da comparação */}
      {comparison && (
        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-semibold">Comparação entre capturas</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Intervalo entre observações:{' '}
                <strong className="mono-num text-[var(--text-primary)]">
                  {formatUptime(Math.floor(comparison.intervalMs / 1000))}
                </strong>{' '}
                ({formatDateTime(comparison.fromCapture.capturedAt)} → {formatDateTime(comparison.toCapture.capturedAt)})
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs mono-num">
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
          </div>

          {comparison.unverifiedSections.length > 0 && (
            <div className="card-elevated p-3 text-xs text-[var(--warn)] flex items-start gap-2">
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
                    const st = DIFF_STYLE[c.kind];
                    return (
                      <tr key={c.id} className="border-b border-[var(--border-subtle)] last:border-0 align-top">
                        <td className="py-2 pr-3">
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap"
                            style={{ backgroundColor: st.bg, color: st.color }}
                          >
                            {st.label}
                          </span>
                        </td>
                        <td className="py-2 pr-3">
                          <div className="font-medium">{c.entity}</div>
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
                          <div className="mono-num text-[var(--text-muted)]">{formatDateTime(c.observedAt)}</div>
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
      )}

      {/* Lista de capturas armazenadas */}
      <div className="card p-4 space-y-3">
        <h3 className="text-sm font-semibold">Capturas de inventário salvas ({captures.length})</h3>
        {captures.length === 0 ? (
          <div className="text-xs text-[var(--text-muted)]">
            Nenhuma captura registrada ainda. Clique em <strong>Nova captura manual</strong> para criar sua linha de
            base e comparar mudanças futuras.
          </div>
        ) : (
          <div className="space-y-2">
            {captures.map((c) => (
              <div
                key={c.id}
                className="card-elevated p-3 flex items-center justify-between gap-3 flex-wrap text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold">{c.label}</span>
                    {c.partialRead && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-[rgba(245,165,36,0.16)] text-[#f5a524]">
                        Leitura parcial ({c.warningCount} aviso(s))
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    {formatDateTime(c.capturedAt)} • {c.osLabel} • {c.volumeCount} vol. • {c.displayCount} mon. •{' '}
                    {c.gpuCount} GPU(s) • Plano: {c.powerPlanName ?? 'Não disponível'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(c.id)}
                  title="Excluir captura do armazenamento local"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--danger)] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Excluir
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
