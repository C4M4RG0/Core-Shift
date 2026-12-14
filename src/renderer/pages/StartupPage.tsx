import { useEffect, useState } from 'react';
import { Power, RefreshCw } from 'lucide-react';
import type { StartupEntry } from '@shared/types/management';
import {
  Button,
  ChangeNote,
  EmptyState,
  List,
  ListRow,
  Panel,
  RiskMeter,
  StateBadge,
  Switch,
  Toast
} from '@renderer/components/ui';

export function StartupPage() {
  const [items, setItems] = useState<StartupEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await window.coreshift.management.listStartup());
    } catch {
      setError('Não foi possível consultar os itens de inicialização. Tente atualizar novamente.');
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
    } catch {
      setError('Não foi possível alterar este item de inicialização. Tente atualizar a lista.');
    }
  };

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      <Panel
        title={`Itens de inicialização do Windows (${items.length})`}
        description="Itens do usuário (HKCU) são alternados pelo mecanismo oficial StartupApproved\\Run sem apagar entradas."
        actions={
          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void load()}
          >
            Atualizar lista
          </Button>
        }
      />

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      <Panel padded={false}>
        {items.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Power className="w-5 h-5" />}
              title={loading ? 'Consultando itens de inicialização…' : 'Nenhum item de inicialização encontrado'}
              description="Atualize a lista para consultar novamente as entradas configuradas no Windows."
              actionLabel={loading ? undefined : 'Atualizar lista'}
              onAction={loading ? undefined : () => void load()}
            />
          </div>
        ) : (
          <List ariaLabel="Itens de inicialização do Windows" className="border-0">
            {items.map((item) => {
              const isUserEntry = item.origin === 'hkcu-run';
              const disabled = item.protected || !isUserEntry;
              return (
                <ListRow key={item.id} className="flex-wrap lg:flex-nowrap gap-3 py-3 px-4">
                  <div className="min-w-0 space-y-0.5 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">{item.name}</span>
                      <span className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[11px] mono-num text-[var(--text-secondary)]">
                        {item.origin}
                      </span>
                      {item.protected && (
                        <span className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[11px] text-[var(--accent)]">
                          Protegido
                        </span>
                      )}
                    </div>
                    <div
                      className="text-[11px] text-[var(--text-muted)] mono-num truncate selectable"
                      title={item.command}
                    >
                      {item.command}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 flex-wrap justify-end shrink-0">
                    <RiskMeter level={isUserEntry ? 'safe' : 'moderate'} />
                    <ChangeNote reversible restart="logoff" />
                    <StateBadge state={item.enabled ? 'applied' : 'not-applied'} />
                    <Switch
                      label={item.enabled ? 'Ativo na inicialização' : 'Desativado'}
                      checked={item.enabled}
                      disabled={disabled}
                      disabledReason={
                        item.protected
                          ? item.protectedReason ?? 'Item protegido do sistema'
                          : !isUserEntry
                            ? 'Apenas itens HKCU podem ser alternados sem elevação administrativa'
                            : undefined
                      }
                      onChange={() => void handleToggle(item)}
                    />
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
