import { useEffect, useMemo, useState } from 'react';
import { Play, RefreshCw, RotateCcw, Shield, Sliders, StopCircle } from 'lucide-react';
import { translateAppError } from '@shared/lib/error-translator';
import type { ServiceAction, ServiceEntry } from '@shared/types/management';

type PendingServiceAction =
  | { svc: ServiceEntry; kind: 'control'; action: ServiceAction }
  | { svc: ServiceEntry; kind: 'restore-mode' };

const START_MODE_OPTIONS: Array<{ value: '' | ServiceAction; label: string }> = [
  { value: '', label: 'Alterar modo…' },
  { value: 'set-auto', label: 'Automático' },
  { value: 'set-auto-delayed', label: 'Automático (Atrasado)' },
  { value: 'set-manual', label: 'Manual' },
  { value: 'set-disabled', label: 'Desativado' }
];

const SERVICE_ACTION_LABELS: Record<ServiceAction, string> = {
  start: 'Iniciar serviço',
  stop: 'Parar serviço',
  restart: 'Reiniciar serviço',
  'set-manual': 'Definir inicialização como Manual',
  'set-auto': 'Definir inicialização como Automático',
  'set-auto-delayed': 'Definir inicialização como Automático (Atrasado)',
  'set-disabled': 'Desativar serviço'
};
import {
  Button,
  ChangeNote,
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

const STATE_OPTIONS = [
  { value: 'all', label: 'Todos os estados' },
  { value: 'running', label: 'Em execução (Running)' },
  { value: 'stopped', label: 'Parados (Stopped)' }
];

export function ServicesPage() {
  const [items, setItems] = useState<ServiceEntry[]>([]);
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingServiceAction | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await window.coreshift.management.listServices());
    } catch {
      setError('Não foi possível listar os serviços do Windows. Tente atualizar novamente.');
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
      const res =
        pendingAction.kind === 'restore-mode'
          ? await window.coreshift.management.restoreServiceMode(pendingAction.svc.name)
          : await window.coreshift.management.controlService(pendingAction.svc.name, pendingAction.action);
      setMessage(res.message);
      setPendingAction(null);
      await load();
    } catch (err) {
      setError(translateAppError(err, 'Serviços').message);
    }
  };

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      <Panel>
        <div className="flex items-end justify-between flex-wrap gap-3">
          <div className="flex items-end gap-2 flex-wrap">
            <TextField
              label="Buscar serviço"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nome ou descrição…"
              className="w-64"
            />
            <Select
              label="Estado"
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              options={STATE_OPTIONS}
            />
            <span className="text-[12.5px] text-[var(--text-muted)] mono-num pb-1.5">
              {filtered.length} serviços
            </span>
          </div>

          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void load()}
          >
            Atualizar serviços
          </Button>
        </div>
      </Panel>

      {message && <Toast tone="safe" message={message} onDismiss={() => setMessage(null)} />}
      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      {pendingAction && (
        <Panel className="border-[var(--warn)]">
          <div className="flex items-center justify-between flex-wrap gap-3 text-[12.5px]">
            <div>
              Confirmar ação{' '}
              <strong>
                {pendingAction.kind === 'restore-mode'
                  ? `Restaurar modo original (${pendingAction.svc.previousStartMode ?? 'anterior'})`
                  : SERVICE_ACTION_LABELS[pendingAction.action] ?? pendingAction.action}
              </strong>{' '}
              no serviço <strong>{pendingAction.svc.displayName}</strong> ({pendingAction.svc.name})?
              {pendingAction.svc.dependencies.length > 0 && (
                <span className="text-[var(--text-secondary)]">
                  {' '}
                  Dependências: {pendingAction.svc.dependencies.join(', ')}.
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="primary" onClick={() => void executeAction()}>
                Confirmar ação
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setPendingAction(null)}>
                Cancelar
              </Button>
            </div>
          </div>
        </Panel>
      )}

      <Panel padded={false}>
        {filtered.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Sliders className="w-5 h-5" />}
              title={loading ? 'Consultando serviços do Windows…' : 'Nenhum serviço encontrado'}
              description="Limpe os filtros ou atualize a leitura para consultar novamente os serviços do sistema."
              actionLabel={loading ? undefined : 'Limpar filtros'}
              onAction={
                loading
                  ? undefined
                  : () => {
                      setSearch('');
                      setStateFilter('all');
                    }
              }
            />
          </div>
        ) : (
          <List ariaLabel="Serviços do Windows" className="border-0">
            {filtered.slice(0, 200).map((s) => {
              const isRunning = s.state.toLowerCase() === 'running';
              return (
                <ListRow key={s.name} className="flex-wrap lg:flex-nowrap gap-3 py-3 px-4">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                        {s.displayName}
                      </span>
                      <span className="mono-num text-[11px] text-[var(--text-muted)]">({s.name})</span>
                      <span className="mono-num text-[11px] px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                        {s.startMode}
                      </span>
                      {s.protected && (
                        <span
                          title={s.protectedReason ?? 'Serviço protegido'}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[11px] text-[var(--accent)]"
                        >
                          <Shield className="w-3 h-3" aria-hidden="true" />
                          Protegido
                        </span>
                      )}
                    </div>
                    {s.description && (
                      <div
                        className="text-[11px] text-[var(--text-muted)] line-clamp-1 max-w-2xl"
                        title={s.description}
                      >
                        {s.description}
                      </div>
                    )}
                    {s.dependencies.length > 0 && (
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">
                        Dependências: {s.dependencies.join(', ')}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3 flex-wrap justify-end shrink-0">
                    <RiskMeter level={s.protected ? 'advanced' : 'moderate'} />
                    <ChangeNote reversible restart="none" />
                    <StateBadge state={isRunning ? 'applied' : 'not-applied'} />
                    {!isRunning ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Play className="w-3 h-3" />}
                        onClick={() => setPendingAction({ svc: s, kind: 'control', action: 'start' })}
                      >
                        Iniciar serviço
                      </Button>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={s.protected}
                          disabledReason={s.protected ? s.protectedReason ?? 'Serviço protegido do sistema' : undefined}
                          icon={<StopCircle className="w-3 h-3" />}
                          onClick={() => setPendingAction({ svc: s, kind: 'control', action: 'stop' })}
                        >
                          Parar serviço
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={s.protected}
                          disabledReason={s.protected ? s.protectedReason ?? 'Serviço protegido do sistema' : undefined}
                          icon={<RefreshCw className="w-3 h-3" />}
                          onClick={() => setPendingAction({ svc: s, kind: 'control', action: 'restart' })}
                        >
                          Reiniciar
                        </Button>
                      </>
                    )}
                    {!s.protected && (
                      <Select
                        label="Modo"
                        aria-label={`Alterar modo de inicialização de ${s.displayName}`}
                        value=""
                        onChange={(e) => {
                          const val = e.target.value as '' | ServiceAction;
                          if (val) setPendingAction({ svc: s, kind: 'control', action: val });
                        }}
                        options={START_MODE_OPTIONS}
                      />
                    )}
                    {s.previousStartMode && (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<RotateCcw className="w-3 h-3" />}
                        onClick={() => setPendingAction({ svc: s, kind: 'restore-mode' })}
                      >
                        Restaurar modo original ({s.previousStartMode})
                      </Button>
                    )}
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
