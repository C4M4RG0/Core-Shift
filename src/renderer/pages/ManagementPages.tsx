import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, Shield, XCircle } from 'lucide-react';
import type { ProcessEntry } from '@shared/types/management';
import { Button, EmptyState, Panel, TextField, Toast } from '@renderer/components/ui';
import { formatBytes, textOrUnavailable } from '@renderer/lib/format';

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
    } catch {
      setError('Não foi possível listar os processos em execução. Tente atualizar novamente.');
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
    } catch {
      setError('Não foi possível encerrar o processo selecionado. Verifique se ele exige permissão administrativa.');
    }
  };

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      <Panel>
        <div className="flex items-end justify-between flex-wrap gap-3">
          <div className="flex items-end gap-2.5 flex-wrap">
            <TextField
              label="Buscar processo"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nome, PID, fabricante ou caminho…"
              className="w-72"
            />
            <span className="text-[12.5px] text-[var(--text-muted)] mono-num pb-1.5">
              {filtered.length} processos
            </span>
          </div>

          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void load()}
          >
            Atualizar lista
          </Button>
        </div>
      </Panel>

      {message && <Toast tone="safe" message={message} onDismiss={() => setMessage(null)} />}
      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      {confirmPid && (
        <Panel className="border-[var(--warn)]">
          <div className="flex items-center justify-between flex-wrap gap-3 text-[12.5px]">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[var(--warn)] shrink-0" aria-hidden="true" />
              <span>
                Confirmar encerramento de <strong>{confirmPid.name}</strong> (PID {confirmPid.pid})? Dados não salvos
                no programa podem ser perdidos.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="danger" onClick={() => void handleTerminate()}>
                Confirmar encerramento
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setConfirmPid(null)}>
                Cancelar
              </Button>
            </div>
          </div>
        </Panel>
      )}

      <Panel>
        {filtered.length === 0 ? (
          <EmptyState
            title={loading ? 'Carregando processos…' : 'Nenhum processo encontrado'}
            description="Limpe o filtro de busca ou atualize a lista para consultar os processos em execução."
            actionLabel={loading ? undefined : 'Limpar filtro'}
            onAction={loading ? undefined : () => setSearch('')}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px] border-collapse">
              <thead>
                <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)] text-[11px]">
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
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[11px] text-[var(--accent)]"
                          >
                            <Shield className="w-2.5 h-2.5" aria-hidden="true" />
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
                    <td
                      className="py-2 pr-3 text-[11px] text-[var(--text-secondary)] max-w-md truncate"
                      title={p.executablePath ?? ''}
                    >
                      {p.company ? `${p.company} — ` : ''}
                      {textOrUnavailable(p.executablePath)}
                    </td>
                    <td className="py-2 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={p.protected}
                        disabledReason={p.protected ? p.protectedReason ?? 'Processo protegido do sistema' : undefined}
                        icon={<XCircle className="w-3 h-3" />}
                        onClick={() => setConfirmPid(p)}
                        className="text-[var(--danger)]"
                      >
                        Encerrar
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

export { ServicesPage } from './ServicesPage';
export { StartupPage } from './StartupPage';
export { AppsPage } from './AppsPage';
export { CleanupPage } from './CleanupPage';
