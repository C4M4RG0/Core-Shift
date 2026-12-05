import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  Play,
  RefreshCw,
  Shield,
  Square,
  StopCircle,
  Trash2,
  XCircle
} from 'lucide-react';
import type {
  AppCategory,
  CleanupCategoryId,
  CleanupExecuteReport,
  CleanupExecutionPlanPreview,
  CleanupScanReport,
  InstalledAppEntry,
  ProcessEntry,
  ServiceAction,
  ServiceEntry,
  StartupEntry
} from '@shared/types/management';
import { formatBytes, textOrUnavailable } from '@renderer/lib/format';
import { EssentialsInstallerTab } from '@renderer/components/EssentialsInstallerTab';
import { AppsUpdaterTab } from '@renderer/components/AppsUpdaterTab';
import { AppListItemCard } from '@renderer/components/AppListItemCard';
import { DebloatInventoryView } from '@renderer/components/DebloatInventoryView';
import { DeepCleanPreviewTab } from '@renderer/components/DeepCleanPreviewTab';
import { StorageAnalyzerTab } from '@renderer/components/StorageAnalyzerTab';

/* ============================================================================
 * 1. PROCESSOS
 * ============================================================================ */
export function ProcessesPage() {
  const [items, setItems] = useState<ProcessEntry[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmPid, setConfirmPid] = useState<ProcessEntry | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await window.coreshift.management.listProcesses());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        String(p.pid).includes(q) ||
        (p.company ?? '').toLowerCase().includes(q) ||
        (p.executablePath ?? '').toLowerCase().includes(q)
    );
  }, [items, search]);

  const handleTerminate = async () => {
    if (!confirmPid) return;
    setError(null);
    setMessage(null);
    try {
      const res = await window.coreshift.management.terminateProcess(confirmPid.pid, confirmPid.name);
      setMessage(res.message);
      setConfirmPid(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      <div className="card p-3.5 flex items-center justify-between flex-wrap gap-3 text-xs">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar processo, PID, fabricante ou caminho…"
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] outline-none focus:border-[var(--accent)] w-72"
          />
          <span className="text-[var(--text-muted)] mono-num">{filtered.length} processos</span>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </button>
      </div>

      {message && <div className="card p-3 text-xs text-[var(--ok)]">{message}</div>}
      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      {confirmPid && (
        <div className="card p-3.5 border-[var(--warn)]/60 flex items-center justify-between flex-wrap gap-3 text-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[var(--warn)]" />
            <span>
              Confirmar encerramento de <strong>{confirmPid.name}</strong> (PID {confirmPid.pid})? Dados não salvos no
              programa podem ser perdidos.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleTerminate()}
              className="px-3 py-1 rounded-lg bg-[var(--danger)] text-white font-medium cursor-pointer"
            >
              Confirmar encerramento
            </button>
            <button
              type="button"
              onClick={() => setConfirmPid(null)}
              className="px-3 py-1 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="card p-4 overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
              <th className="py-2 pr-3 font-medium">Processo</th>
              <th className="py-2 pr-3 font-medium">PID</th>
              <th className="py-2 pr-3 font-medium">RAM</th>
              <th className="py-2 pr-3 font-medium">CPU (s)</th>
              <th className="py-2 pr-3 font-medium">Fabricante / Caminho</th>
              <th className="py-2 font-medium text-right">Ação</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => (
              <tr key={`${p.pid}-${p.name}`} className="border-b border-[var(--border-subtle)] last:border-0">
                <td className="py-2 pr-3 font-medium">
                  <div className="flex items-center gap-1.5">
                    <span>{p.name}</span>
                    {p.protected && (
                      <span
                        title={p.protectedReason ?? 'Processo protegido'}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] text-[var(--accent)]"
                      >
                        <Shield className="w-2.5 h-2.5" />
                        Protegido
                      </span>
                    )}
                  </div>
                </td>
                <td className="py-2 pr-3 mono-num text-[var(--text-secondary)]">{p.pid}</td>
                <td className="py-2 pr-3 mono-num">{formatBytes(p.workingSetBytes)}</td>
                <td className="py-2 pr-3 mono-num text-[var(--text-secondary)]">
                  {p.cpuSeconds !== null ? `${p.cpuSeconds}s` : '—'}
                </td>
                <td className="py-2 pr-3 text-[11px] text-[var(--text-secondary)] max-w-md truncate" title={p.executablePath ?? ''}>
                  {p.company ? `${p.company} — ` : ''}
                  {textOrUnavailable(p.executablePath)}
                </td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    disabled={p.protected}
                    onClick={() => setConfirmPid(p)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] hover:text-[var(--danger)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <XCircle className="w-3 h-3" />
                    Encerrar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. SERVIÇOS
 * ============================================================================ */
export function ServicesPage() {
  const [items, setItems] = useState<ServiceEntry[]>([]);
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [pendingAction, setPendingAction] = useState<{ svc: ServiceEntry; action: ServiceAction } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await window.coreshift.management.listServices());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((s) => {
      if (stateFilter !== 'all' && s.state.toLowerCase() !== stateFilter) return false;
      if (q && !`${s.name} ${s.displayName} ${s.description ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, search, stateFilter]);

  const executeAction = async () => {
    if (!pendingAction) return;
    setError(null);
    setMessage(null);
    try {
      const res = await window.coreshift.management.controlService(pendingAction.svc.name, pendingAction.action);
      setMessage(res.message);
      setPendingAction(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      <div className="card p-3.5 flex items-center justify-between flex-wrap gap-3 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar serviço ou descrição…"
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] outline-none focus:border-[var(--accent)] w-64"
          />
          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
          >
            <option value="all">Todos os estados</option>
            <option value="running">Em execução (Running)</option>
            <option value="stopped">Parados (Stopped)</option>
          </select>
          <span className="text-[var(--text-muted)] mono-num">{filtered.length} serviços</span>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </button>
      </div>

      {message && <div className="card p-3 text-xs text-[var(--ok)]">{message}</div>}
      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      {pendingAction && (
        <div className="card p-3.5 border-[var(--warn)]/60 flex items-center justify-between flex-wrap gap-3 text-xs">
          <div>
            Confirmar ação <strong>{pendingAction.action}</strong> no serviço{' '}
            <strong>{pendingAction.svc.displayName}</strong> ({pendingAction.svc.name})?
            {pendingAction.svc.dependencies.length > 0 && (
              <span className="text-[var(--text-secondary)]">
                {' '}
                Dependências: {pendingAction.svc.dependencies.join(', ')}.
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void executeAction()}
              className="px-3 py-1 rounded-lg font-medium text-[#061210] cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Confirmar
            </button>
            <button
              type="button"
              onClick={() => setPendingAction(null)}
              className="px-3 py-1 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="card p-4 overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
              <th className="py-2 pr-3 font-medium">Serviço</th>
              <th className="py-2 pr-3 font-medium">Estado</th>
              <th className="py-2 pr-3 font-medium">Inicialização</th>
              <th className="py-2 pr-3 font-medium">Dependências</th>
              <th className="py-2 font-medium text-right">Controle</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, 200).map((s) => (
              <tr key={s.name} className="border-b border-[var(--border-subtle)] last:border-0 align-top">
                <td className="py-2 pr-3">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-medium">{s.displayName}</span>
                    <span className="mono-num text-[10px] text-[var(--text-muted)]">({s.name})</span>
                    {s.protected && (
                      <span
                        title={s.protectedReason ?? 'Serviço protegido'}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] text-[var(--accent)]"
                      >
                        <Shield className="w-2.5 h-2.5" />
                        Protegido
                      </span>
                    )}
                  </div>
                  {s.description && (
                    <div className="text-[11px] text-[var(--text-muted)] line-clamp-1 max-w-xl" title={s.description}>
                      {s.description}
                    </div>
                  )}
                </td>
                <td className="py-2 pr-3 mono-num">{s.state}</td>
                <td className="py-2 pr-3 mono-num text-[var(--text-secondary)]">{s.startMode}</td>
                <td className="py-2 pr-3 text-[11px] text-[var(--text-secondary)]">
                  {s.dependencies.length > 0 ? s.dependencies.join(', ') : '—'}
                </td>
                <td className="py-2 text-right whitespace-nowrap space-x-1.5">
                  {s.state.toLowerCase() !== 'running' ? (
                    <button
                      type="button"
                      onClick={() => setPendingAction({ svc: s, action: 'start' })}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      Iniciar
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={s.protected}
                      onClick={() => setPendingAction({ svc: s, action: 'stop' })}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <StopCircle className="w-3 h-3" />
                      Parar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. INICIALIZAÇÃO
 * ============================================================================ */
export function StartupPage() {
  const [items, setItems] = useState<StartupEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await window.coreshift.management.listStartup());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleToggle = async (item: StartupEntry) => {
    setError(null);
    try {
      await window.coreshift.management.toggleStartup(item.name, item.origin, !item.enabled);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      <div className="card p-3.5 flex items-center justify-between gap-3 text-xs">
        <div>
          <span className="font-semibold">Itens de inicialização do Windows ({items.length})</span>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Itens do usuário (HKCU) são alternados pelo mecanismo oficial StartupApproved\Run sem apagar entradas.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </button>
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      <div className="space-y-2">
        {items.map((item) => (
          <div key={item.id} className="card p-3.5 flex items-center justify-between gap-3 flex-wrap text-xs">
            <div className="min-w-0 space-y-0.5 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold">{item.name}</span>
                <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] mono-num">{item.origin}</span>
                {item.protected && (
                  <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] text-[var(--accent)]">
                    Protegido
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mono-num truncate selectable" title={item.command}>
                {item.command}
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={item.enabled}
              disabled={item.protected || item.origin !== 'hkcu-run'}
              onClick={() => void handleToggle(item)}
              title={
                item.protected
                  ? item.protectedReason ?? 'Protegido'
                  : item.origin !== 'hkcu-run'
                    ? 'Apenas itens HKCU podem ser alternados sem elevação administrativa'
                    : item.enabled
                      ? 'Desabilitar na inicialização'
                      : 'Habilitar na inicialização'
              }
              className="w-10 h-5 rounded-full p-0.5 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed shrink-0"
              style={{ backgroundColor: item.enabled ? 'var(--accent)' : 'var(--bg-elevated)' }}
            >
              <span
                className="block w-4 h-4 rounded-full bg-white transition-transform"
                style={{ transform: item.enabled ? 'translateX(20px)' : 'translateX(0)' }}
              />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ============================================================================
 * 4 & 5. APLICATIVOS & DEBLOAT
 * ============================================================================ */
const APP_CAT_LABEL: Record<AppCategory, string> = {
  win32: 'Tradicional (Win32)',
  'store-appx': 'Microsoft Store (Appx)',
  provisioned: 'Provisionado',
  'optional-feature': 'Recurso opcional',
  'system-essential': 'Componente protegido'
};

export function AppsPage({ debloatMode = false }: { debloatMode?: boolean }) {
  if (debloatMode) {
    return <DebloatInventoryView />;
  }
  return <AppsInventoryPage />;
}

function AppsInventoryPage() {
  const [tab, setTab] = useState<'inventory' | 'essentials' | 'updates'>('inventory');
  const [items, setItems] = useState<InstalledAppEntry[]>([]);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [loading, setLoading] = useState(false);
  const [confirmApp, setConfirmApp] = useState<InstalledAppEntry | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await window.coreshift.management.listApps());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((a) => {
      if (catFilter !== 'all' && a.category !== catFilter) return false;
      if (
        q &&
        !`${a.displayName} ${a.name} ${a.publisher ?? ''} ${a.publisherCertificate ?? ''} ${a.packageFullName ?? ''} ${a.packageFamilyName ?? ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [items, search, catFilter]);

  const handleRemove = async () => {
    if (!confirmApp || !confirmApp.packageFullName) return;
    setError(null);
    setMessage(null);
    try {
      const res = await window.coreshift.management.removeAppx(confirmApp.name, confirmApp.packageFullName);
      setMessage(
        `Aplicativo "${confirmApp.displayName}" removido.${res.reinstallGuide ? ` ${res.reinstallGuide}` : ''}`
      );
      setConfirmApp(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      <div
        role="tablist"
        aria-label="Seções de Aplicativos"
        className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
      >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'inventory'}
            onClick={() => setTab('inventory')}
            className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
            style={{
              backgroundColor: tab === 'inventory' ? 'var(--accent-soft)' : 'transparent',
              color: tab === 'inventory' ? 'var(--accent-text)' : 'var(--text-secondary)',
              border: tab === 'inventory' ? '1px solid var(--accent-border)' : '1px solid transparent'
            }}
          >
            Inventário instalado ({items.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'essentials'}
            onClick={() => setTab('essentials')}
            className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
            style={{
              backgroundColor: tab === 'essentials' ? 'var(--accent-soft)' : 'transparent',
              color: tab === 'essentials' ? 'var(--accent-text)' : 'var(--text-secondary)',
              border: tab === 'essentials' ? '1px solid var(--accent-border)' : '1px solid transparent'
            }}
          >
            Instalar essenciais
          </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'updates'}
          onClick={() => setTab('updates')}
          className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
          style={{
            backgroundColor: tab === 'updates' ? 'var(--accent-soft)' : 'transparent',
            color: tab === 'updates' ? 'var(--accent-text)' : 'var(--text-secondary)',
            border: tab === 'updates' ? '1px solid var(--accent-border)' : '1px solid transparent'
          }}
        >
          Atualizar aplicativos
        </button>
      </div>

      {tab === 'essentials' ? (
        <EssentialsInstallerTab onQueueFinished={() => void load()} />
      ) : tab === 'updates' ? (
        <AppsUpdaterTab onQueueFinished={() => void load()} />
      ) : (
        <>
      <div className="card p-3.5 flex items-center justify-between flex-wrap gap-3 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar aplicativo ou fabricante…"
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] outline-none focus:border-[var(--accent)] w-64"
          />
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
          >
            <option value="all">Todas as categorias</option>
            <option value="store-appx">Microsoft Store (Removíveis)</option>
            <option value="win32">Tradicionais (Win32)</option>
            <option value="system-essential">Componentes protegidos</option>
          </select>
          <span className="text-[var(--text-muted)] mono-num">{filtered.length} itens</span>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </button>
      </div>

      {message && <div className="card p-3 text-xs text-[var(--ok)] selectable">{message}</div>}
      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      {confirmApp && (
        <div className="card p-3.5 border-[var(--warn)]/60 space-y-2 text-xs">
          <div className="font-semibold text-[var(--warn)]">
            Confirmar remoção do pacote: {confirmApp.displayName}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] space-y-0.5 mono-num break-all">
            <div>Pacote alvo: {confirmApp.name}</div>
            {confirmApp.packageFullName && <div>Identidade exata: {confirmApp.packageFullName}</div>}
          </div>
          {confirmApp.reinstallGuide && (
            <div className="text-[var(--text-secondary)]">Reinstalação: {confirmApp.reinstallGuide}</div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRemove()}
              className="cs-focus-ring px-3 py-1 rounded-lg bg-[var(--danger)] text-white font-medium cursor-pointer"
            >
              Confirmar remoção
            </button>
            <button
              type="button"
              onClick={() => setConfirmApp(null)}
              className="cs-focus-ring px-3 py-1 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {filtered.slice(0, 200).map((a) => {
          const badges = [
            { label: APP_CAT_LABEL[a.category], color: 'var(--text-secondary)' },
            ...(a.protected
              ? [{ label: 'Protegido', color: 'var(--accent)', bg: 'var(--accent-soft)' }]
              : []),
            ...(a.displayNameFallbackUsed
              ? [{ label: 'Nome do pacote (fallback)', color: 'var(--warn)' }]
              : [])
          ];
          const primaryId = a.packageFamilyName ?? a.packageFullName ?? a.systemIdentifier ?? a.name;

          return (
            <AppListItemCard
              key={a.id}
              iconAppId={a.id}
              hasIconCandidate={Boolean(a.hasIconCandidate)}
              displayName={a.displayName}
              packageName={a.systemIdentifier ?? a.name}
              packageType={a.packageType ?? (a.category === 'win32' ? 'Win32' : 'Appx/MSIX')}
              originLabel={a.installOrigin ?? 'Não identificada'}
              codeId={primaryId !== (a.systemIdentifier ?? a.name) ? primaryId : a.name}
              versionLabel={textOrUnavailable(a.version)}
              badges={badges}
              details={[
                { label: 'Publicador', value: a.publisher ?? 'Não identificado' },
                { label: 'Certificado do publicador', value: a.publisherCertificate, mono: true, copyable: true },
                { label: 'Identidade completa', value: a.packageFullName, mono: true, copyable: true },
                { label: 'PackageFamilyName', value: a.packageFamilyName, mono: true, copyable: true },
                { label: 'Escopo de instalação', value: a.installScope ?? 'Não identificado' },
                { label: 'Arquitetura', value: a.architecture ?? 'Não identificada', mono: true },
                { label: 'Assinatura do pacote', value: a.signatureKind ?? 'Não verificada' },
                { label: 'ID WinGet confirmado', value: a.wingetId, mono: true, copyable: true },
                { label: 'Fonte WinGet', value: a.wingetSource },
                { label: 'Proteção', value: a.protectedReason },
                { label: 'Reinstalação', value: a.reinstallGuide }
              ]}
              actions={
                a.removable ? (
                  <button
                    type="button"
                    onClick={() => setConfirmApp(a)}
                    className="cs-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:text-[var(--danger)] hover:border-[var(--danger)] cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remover pacote
                  </button>
                ) : undefined
              }
            />
          );
        })}
      </div>
        </>
      )}
    </div>
  );
}

/* ============================================================================
 * 6. LIMPEZA ASSISTIDA (5 ETAPAS OBRIGATÓRIAS)
 * ============================================================================ */
export function CleanupPage() {
  const [cleanupTab, setCleanupTab] = useState<'assisted' | 'deep-preview' | 'storage-analysis'>('assisted');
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    void runScan();
  }, []);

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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      <div
        role="tablist"
        aria-label="Modos de Limpeza"
        className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={cleanupTab === 'assisted'}
          onClick={() => setCleanupTab('assisted')}
          className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
          style={{
            backgroundColor: cleanupTab === 'assisted' ? 'var(--accent-soft)' : 'transparent',
            color: cleanupTab === 'assisted' ? 'var(--accent-text)' : 'var(--text-secondary)',
            border: cleanupTab === 'assisted' ? '1px solid var(--accent-border)' : '1px solid transparent'
          }}
        >
          Limpeza assistida
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={cleanupTab === 'deep-preview'}
          onClick={() => setCleanupTab('deep-preview')}
          className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
          style={{
            backgroundColor: cleanupTab === 'deep-preview' ? 'var(--accent-soft)' : 'transparent',
            color: cleanupTab === 'deep-preview' ? 'var(--accent-text)' : 'var(--text-secondary)',
            border: cleanupTab === 'deep-preview' ? '1px solid var(--accent-border)' : '1px solid transparent'
          }}
        >
          Deep Clean (Rápida / Profunda / Personalizada)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={cleanupTab === 'storage-analysis'}
          onClick={() => setCleanupTab('storage-analysis')}
          className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
          style={{
            backgroundColor: cleanupTab === 'storage-analysis' ? 'var(--accent-soft)' : 'transparent',
            color: cleanupTab === 'storage-analysis' ? 'var(--accent-text)' : 'var(--text-secondary)',
            border: cleanupTab === 'storage-analysis' ? '1px solid var(--accent-border)' : '1px solid transparent'
          }}
        >
          Análise de armazenamento
        </button>
      </div>

      {cleanupTab === 'deep-preview' ? (
        <DeepCleanPreviewTab />
      ) : cleanupTab === 'storage-analysis' ? (
        <StorageAnalyzerTab />
      ) : (
        <>
      <div className="card p-4 flex items-center justify-between flex-wrap gap-3 text-xs">
        <div>
          <div className="font-semibold text-sm">Limpeza assistida segura</div>
          <p className="text-[var(--text-secondary)]">
            Apenas temporários e caches seguros do usuário. Documentos pessoais, saves de jogos e credenciais nunca são
            excluídos.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void runScan()}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Analisando…' : 'Analisar novamente'}
          </button>
          <button
            type="button"
            disabled={selected.size === 0 || executing || preparingPlan || !scan}
            onClick={() => void handlePreparePlan()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium text-[#061210] cursor-pointer disabled:opacity-40"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Trash2 className="w-3.5 h-3.5" />
            {preparingPlan ? 'Congelando prévia…' : `Limpar selecionados (${formatBytes(selectedBytes)})`}
          </button>
        </div>
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}
      {execReport && (
        <div className="card p-3.5 text-xs text-[var(--ok)]">
          Limpeza concluída: {execReport.deletedFiles} item(ns) removidos ({formatBytes(execReport.reclaimedBytes)}{' '}
          recuperados); {execReport.skippedFiles} em uso/ignorados.
        </div>
      )}

      {preparedPlan && (
        <div className="card p-4 border-[var(--warn)]/60 space-y-2.5 text-xs">
          <div className="font-semibold text-[var(--warn)] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            Confirmar exclusão permanente do plano imutável ({preparedPlan.fileCount} arquivo(s) ·{' '}
            {formatBytes(preparedPlan.totalBytes)})
          </div>
          <p className="text-[var(--text-secondary)]">
            Apenas os {preparedPlan.fileCount} arquivo(s) efetivamente identificados na prévia das{' '}
            {preparedPlan.categories.length} categoria(s) selecionada(s) serão removidos após revalidação de identidade,
            volume e caminho. Pastas só são removidas se estiverem comprovadamente vazias; arquivos novos, alterados,
            bloqueados ou atrás de junções/links permanecem intactos.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={executing}
              onClick={() => void handleExecute()}
              className="px-3.5 py-1.5 rounded-lg bg-[var(--danger)] text-white font-medium cursor-pointer disabled:opacity-50"
            >
              {executing ? 'Limpando…' : 'Confirmar exclusão'}
            </button>
            <button
              type="button"
              onClick={() => setPreparedPlan(null)}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {(scan?.categories ?? []).map((cat) => {
          const isSel = selected.has(cat.id);
          return (
            <div key={cat.id} className="card p-4 space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <button
                    type="button"
                    disabled={!cat.accessible || cat.fileCount === 0}
                    onClick={() => toggle(cat.id)}
                    className="mt-0.5 cursor-pointer disabled:opacity-35"
                  >
                    {isSel ? (
                      <CheckSquare className="w-4 h-4 text-[var(--accent)]" />
                    ) : (
                      <Square className="w-4 h-4 text-[var(--text-secondary)]" />
                    )}
                  </button>
                  <div className="space-y-1">
                    <div className="font-semibold text-sm">{cat.name}</div>
                    <div className="text-[var(--text-secondary)]">{cat.description}</div>
                    <div className="text-[11px] text-[var(--text-muted)] mono-num selectable">
                      Localização: {cat.location}
                    </div>
                    <div className="text-[11px] text-[var(--warn)]">Riscos: {cat.risk}</div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="mono-num font-semibold text-sm">{formatBytes(cat.reclaimableBytes)}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mono-num">{cat.fileCount} arquivo(s)</div>
                </div>
              </div>

              {cat.sampleFiles.length > 0 && (
                <div className="pl-6 pt-2 border-t border-[var(--border-subtle)] space-y-1">
                  <div className="text-[11px] text-[var(--text-muted)]">Amostra de arquivos identificados:</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-1 text-[11px] font-mono text-[var(--text-secondary)]">
                    {cat.sampleFiles.slice(0, 6).map((f, idx) => (
                      <div key={idx} className="truncate" title={f.path}>
                        {f.name} ({formatBytes(f.sizeBytes)})
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
        </>
      )}
    </div>
  );
}
