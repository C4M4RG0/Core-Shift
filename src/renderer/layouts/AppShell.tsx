import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { NAV_BY_ID, type RouteId } from '@renderer/lib/navigation';
import { Sidebar } from '@renderer/components/Sidebar';
import { PageHeader } from '@renderer/components/ui';
import { useAppStore } from '@renderer/stores/useAppStore';

const AUTO_COLLAPSE_BREAKPOINT_PX = 1100;

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const route = useAppStore((s) => s.route);
  const setRoute = useAppStore((s) => s.setRoute);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const systemInfo = useAppStore((s) => s.systemInfo);
  const appInfo = useAppStore((s) => s.appInfo);
  const loadingSystem = useAppStore((s) => s.loadingSystem);
  const refreshSystemInfo = useAppStore((s) => s.refreshSystemInfo);

  const [isNarrowViewport, setIsNarrowViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < AUTO_COLLAPSE_BREAKPOINT_PX : false
  );

  // Recolhe automaticamente abaixo de 1100 px sem sobrescrever a preferência salva do usuário
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      setIsNarrowViewport(window.innerWidth < AUTO_COLLAPSE_BREAKPOINT_PX);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const collapsed = isNarrowViewport || settings.sidebarCollapsed;
  const activeItem = NAV_BY_ID[route] ?? NAV_BY_ID.overview;
  const appVersion = appInfo?.version ?? null;

  const toggleTheme = () => {
    const next = settings.theme === 'dark' ? 'light' : 'dark';
    void updateSettings({ theme: next });
  };

  const toggleSidebar = () => {
    void updateSettings({ sidebarCollapsed: !settings.sidebarCollapsed });
  };

  return (
    <div className="h-full w-full flex overflow-hidden bg-[var(--bg-base)] text-[var(--text-primary)]">
      {/* Menu lateral colado à borda esquerda */}
      <Sidebar
        route={route}
        collapsed={collapsed}
        version={appVersion}
        theme={settings.theme}
        loadingSystem={loadingSystem}
        onSelectRoute={(next: RouteId) => setRoute(next)}
        onToggleCollapse={toggleSidebar}
        onRefreshSystemInfo={() => void refreshSystemInfo()}
        onToggleTheme={toggleTheme}
      />

      {/* Área principal de conteúdo sobre --bg-surface */}
      <div className="flex-1 min-w-0 flex flex-col bg-[var(--bg-surface)] overflow-hidden">
        <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden py-4 px-[20px] min-[1100px]:px-[24px]">
          <div className="mx-auto w-full max-w-[1440px] flex flex-col gap-[var(--space-header-to-tabs)]">
            <div className="space-y-1">
              {systemInfo && (
                <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-3 flex-wrap">
                  <span className="font-medium text-[var(--text-secondary)]">{systemInfo.os.computerName}</span>
                  <span>
                    {systemInfo.os.isWindows11 ? 'Windows 11' : 'Windows 10'}
                    {systemInfo.os.displayVersion ? ` ${systemInfo.os.displayVersion}` : ''}
                    {systemInfo.os.build ? ` (${systemInfo.os.build})` : ''}
                  </span>
                </div>
              )}
              <PageHeader
                title={activeItem.label}
                description={route === 'diagnostics' ? 'Só leitura: nada é alterado no Windows.' : undefined}
              />
            </div>

            {appInfo && !appInfo.databaseAvailable && (
              <div
                role="alert"
                className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--danger)] flex items-start gap-2.5 text-[12.5px]"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--danger)] mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-[var(--danger)]">
                    Banco de dados local indisponível — ações que exigem registro foram desabilitadas
                  </div>
                  <p className="text-[11.5px] text-[var(--text-secondary)]">
                    O CoreShift não conseguiu abrir o banco SQLite local. Quarentena, backups, restaurações e gravação de histórico ficam bloqueados para evitar perda de rastreamento.
                    {appInfo.databaseError ? ` Detalhe: ${appInfo.databaseError}` : ''}
                  </p>
                </div>
              </div>
            )}

            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
