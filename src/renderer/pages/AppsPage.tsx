import { useEffect, useMemo, useState } from 'react';
import { Package, RefreshCw, Trash2 } from 'lucide-react';
import { translateAppError } from '@shared/lib/error-translator';
import type { AppCategory, InstalledAppEntry } from '@shared/types/management';
import {
  Button,
  EmptyState,
  List,
  Panel,
  Select,
  Tabs,
  TextField,
  Toast,
  type TabItem
} from '@renderer/components/ui';
import { textOrUnavailable } from '@renderer/lib/format';
import { EssentialsInstallerTab } from '@renderer/components/EssentialsInstallerTab';
import { AppsUpdaterTab } from '@renderer/components/AppsUpdaterTab';
import { AppListItemCard } from '@renderer/components/AppListItemCard';
import { DebloatInventoryView } from '@renderer/components/DebloatInventoryView';

const APP_CAT_LABEL: Record<AppCategory, string> = {
  win32: 'Tradicional (Win32)',
  'store-appx': 'Microsoft Store (Appx)',
  provisioned: 'Provisionado',
  'optional-feature': 'Recurso opcional',
  'system-essential': 'Componente protegido'
};

const CAT_FILTER_OPTIONS = [
  { value: 'all', label: 'Todas as categorias' },
  { value: 'store-appx', label: 'Microsoft Store (Removíveis)' },
  { value: 'win32', label: 'Tradicionais (Win32)' },
  { value: 'system-essential', label: 'Componentes protegidos' }
];

type AppsTabId = 'inventory' | 'essentials' | 'updates';

export function AppsPage({ debloatMode = false }: { debloatMode?: boolean }) {
  if (debloatMode) {
    return <DebloatInventoryView />;
  }
  return <AppsInventoryPage />;
}

function AppsInventoryPage() {
  const [tab, setTab] = useState<AppsTabId>('inventory');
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
    } catch {
      setError('Não foi possível listar os aplicativos instalados. Tente atualizar novamente.');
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
      const known = translateAppError(err);
      setError(
        known.code === 'WINDOWS_OP_LOCKED'
          ? known.message
          : 'Não foi possível remover o pacote selecionado. Verifique se o aplicativo está fechado.'
      );
    }
  };

  const tabs = useMemo<readonly TabItem<AppsTabId>[]>(
    () => [
      { id: 'inventory', label: `Inventário instalado (${items.length})` },
      { id: 'essentials', label: 'Instalar essenciais' },
      { id: 'updates', label: 'Atualizar aplicativos' }
    ],
    [items.length]
  );

  return (
    <div className="flex flex-col gap-[var(--space-tabs-to-content)]">
      <Tabs ariaLabel="Seções de Aplicativos" items={tabs} activeId={tab} onChange={setTab} />

      {tab === 'essentials' ? (
        <EssentialsInstallerTab onQueueFinished={() => void load()} />
      ) : tab === 'updates' ? (
        <AppsUpdaterTab onQueueFinished={() => void load()} />
      ) : (
        <>
          <Panel>
            <div className="flex items-end justify-between flex-wrap gap-3">
              <div className="flex items-end gap-2 flex-wrap">
                <TextField
                  label="Buscar aplicativo"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Nome ou fabricante…"
                  className="w-64"
                />
                <Select
                  label="Categoria"
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value)}
                  options={CAT_FILTER_OPTIONS}
                />
                <span className="text-[12.5px] text-[var(--text-muted)] mono-num pb-1.5">
                  {filtered.length} itens
                </span>
              </div>

              <Button
                size="sm"
                variant="secondary"
                loading={loading}
                icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
                onClick={() => void load()}
              >
                Atualizar inventário
              </Button>
            </div>
          </Panel>

          {message && <Toast tone="safe" message={message} onDismiss={() => setMessage(null)} />}
          {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

          {confirmApp && (
            <Panel className="border-[var(--warn)] space-y-2 text-[12.5px]">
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
                <Button size="sm" variant="danger" onClick={() => void handleRemove()}>
                  Confirmar remoção
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setConfirmApp(null)}>
                  Cancelar
                </Button>
              </div>
            </Panel>
          )}

          <Panel padded={false}>
            {filtered.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={<Package className="w-5 h-5" />}
                  title={loading ? 'Consultando aplicativos instalados…' : 'Nenhum aplicativo encontrado'}
                  description="Limpe os filtros ou atualize o inventário para exibir os aplicativos instalados."
                  actionLabel={loading ? undefined : 'Limpar filtros'}
                  onAction={
                    loading
                      ? undefined
                      : () => {
                          setSearch('');
                          setCatFilter('all');
                        }
                  }
                />
              </div>
            ) : (
              <List ariaLabel="Aplicativos instalados" className="border-0">
                {filtered.slice(0, 200).map((a) => {
                  const badges = [
                    { label: APP_CAT_LABEL[a.category], tone: 'neutral' as const },
                    ...(a.protected ? [{ label: 'Protegido', tone: 'accent' as const }] : []),
                    ...(a.displayNameFallbackUsed
                      ? [{ label: 'Nome do pacote (fallback)', tone: 'moderate' as const }]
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
                          <Button
                            size="sm"
                            variant="danger"
                            icon={<Trash2 className="w-3.5 h-3.5" />}
                            onClick={() => setConfirmApp(a)}
                          >
                            Remover pacote
                          </Button>
                        ) : undefined
                      }
                    />
                  );
                })}
              </List>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
