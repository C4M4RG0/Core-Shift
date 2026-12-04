import type { ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun
} from 'lucide-react';
import { NAV_ITEMS, type RouteId } from '@renderer/lib/navigation';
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
  const activeItem = NAV_ITEMS.find((i) => i.id === route) ?? NAV_ITEMS[0]!;

  const toggleTheme = () => {
    const next = settings.theme === 'dark' ? 'light' : 'dark';
    void updateSettings({ theme: next });
  };

  const toggleSidebar = () => {
    void updateSettings({ sidebarCollapsed: !collapsed });
  };

  return (
    <div className="h-full w-full flex overflow-hidden bg-[var(--bg-base)] text-[var(--text-primary)]">
      {/* Menu lateral recolhível */}
      <aside
        className="h-full flex flex-col shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-all duration-200"
        style={{ width: collapsed ? 64 : 244 }}
      >
        {/* Identidade CoreShift */}
        <div className="h-14 px-3 flex items-center justify-between border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 font-bold text-sm"
              style={{
                backgroundColor: 'var(--accent-soft)',
                border: '1px solid var(--accent-border)',
                color: 'var(--accent)'
              }}
            >
              CS
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="font-semibold text-sm leading-tight tracking-tight truncate">
                  CoreShift
                </div>
                <div className="text-[11px] text-[var(--text-muted)] mono-num">
                  v{appInfo?.version ?? '0.1.0'}
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={toggleSidebar}
            title={collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
            className="p-1.5 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {/* Lista dos 21 módulos */}
        <nav className="flex-1 overflow-y-auto p-2 space-y-0.5" aria-label="Módulos do CoreShift">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setRoute(item.id as RouteId)}
                title={
                  collapsed
                    ? `${item.label}${item.available ? '' : ` (Indisponível — v${item.plannedVersion})`}`
                    : item.available
                      ? item.label
                      : `Indisponível na v0.1.0 — previsto para v${item.plannedVersion}`
                }
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-[13px] transition-colors cursor-pointer"
                style={{
                  backgroundColor: isActive ? 'var(--accent-soft)' : 'transparent',
                  color: isActive
                    ? 'var(--accent)'
                    : item.available
                      ? 'var(--text-primary)'
                      : 'var(--text-muted)',
                  border: isActive ? '1px solid var(--accent-border)' : '1px solid transparent'
                }}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && (
                  <>
                    <span className="truncate flex-1 font-medium">{item.label}</span>
                    {!item.available && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                        Em breve
                      </span>
                    )}
                  </>
                )}
              </button>
            );
          })}
        </nav>

        {/* Rodapé de segurança */}
        {!collapsed && (
          <div className="p-3 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)] flex items-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[var(--ok)]" />
            <span className="truncate">Backup automático antes de aplicar</span>
          </div>
        )}
      </aside>

      {/* Conteúdo principal */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Barra superior */}
        <header className="h-14 shrink-0 px-5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-[15px] font-semibold truncate">{activeItem.label}</h1>
            {!activeItem.available && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                Indisponível na v0.1.0
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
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
              title="Atualizar inventário de hardware"
              className="p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSystem ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={settings.theme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
              className="p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {settings.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </header>

        {/* Área rolável da página */}
        <main className="flex-1 overflow-y-auto p-5">{children}</main>
      </div>
    </div>
  );
}
