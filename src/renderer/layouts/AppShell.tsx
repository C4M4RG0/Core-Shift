import type { ReactNode } from 'react';
import { Moon, RefreshCw, Sun } from 'lucide-react';
import { NAV_BY_ID, type RouteId } from '@renderer/lib/navigation';
import { Sidebar } from '@renderer/components/Sidebar';
import { useAppStore } from '@renderer/stores/useAppStore';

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

  const collapsed = settings.sidebarCollapsed;
  const activeItem = NAV_BY_ID[route] ?? NAV_BY_ID.overview;
  const appVersion = appInfo?.version ?? '1.3.2';

  const toggleTheme = () => {
    const next = settings.theme === 'dark' ? 'light' : 'dark';
    void updateSettings({ theme: next });
  };

  const toggleSidebar = () => {
    void updateSettings({ sidebarCollapsed: !collapsed });
  };

  return (
    <div className="h-full w-full flex gap-2.5 sm:gap-3 p-2.5 sm:p-3 overflow-hidden bg-[var(--bg-base)] text-[var(--text-primary)]">
      {/* Menu lateral independente */}
      <Sidebar
        route={route}
        collapsed={collapsed}
        version={appVersion}
        onSelectRoute={(next: RouteId) => setRoute(next)}
        onToggleCollapse={toggleSidebar}
      />

      {/* Painel do conteúdo principal */}
      <div className="cs-main-panel flex-1 min-w-0 flex flex-col rounded-2xl overflow-hidden">
        {/* Barra superior */}
        <header className="h-14 shrink-0 px-4 sm:px-5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <activeItem.icon className="w-4 h-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <h1 className="text-[15px] font-semibold truncate">{activeItem.label}</h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {systemInfo && (
              <div className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                <span className="font-medium text-[var(--text-primary)]">{systemInfo.os.computerName}</span>
                <span>•</span>
                <span>
                  {systemInfo.os.isWindows11 ? 'Windows 11' : 'Windows 10'}
                  {systemInfo.os.displayVersion ? ` ${systemInfo.os.displayVersion}` : ''}
                  {systemInfo.os.build ? ` (${systemInfo.os.build})` : ''}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => void refreshSystemInfo()}
              disabled={loadingSystem}
              aria-label="Atualizar inventário de hardware"
              title="Atualizar inventário de hardware"
              className="cs-focus-ring p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSystem ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={settings.theme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
              title={settings.theme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
              className="cs-focus-ring p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {settings.theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Moon className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        {/* Área rolável da página */}
        <main className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5">{children}</main>
      </div>
    </div>
  );
}
