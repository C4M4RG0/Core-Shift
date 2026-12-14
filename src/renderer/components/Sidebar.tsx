import { useEffect, useState, type FocusEvent, type MouseEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Sun
} from 'lucide-react';
import {
  findGroupForRoute,
  NAV_BY_ID,
  NAV_FOOTER_IDS,
  NAV_GROUPS,
  resolveSidebarActiveId,
  type NavGroup,
  type NavItem,
  type RouteId
} from '@renderer/lib/navigation';
import type { ThemeMode } from '@shared/types/app';

export interface SidebarProps {
  route: RouteId;
  collapsed: boolean;
  version: string | null;
  theme: ThemeMode;
  loadingSystem: boolean;
  onSelectRoute: (route: RouteId) => void;
  onToggleCollapse: () => void;
  onRefreshSystemInfo: () => void;
  onToggleTheme: () => void;
}

interface TooltipState {
  label: string;
  top: number;
  left: number;
}

export function Sidebar({
  route,
  collapsed,
  version,
  theme,
  loadingSystem,
  onSelectRoute,
  onToggleCollapse,
  onRefreshSystemInfo,
  onToggleTheme
}: SidebarProps) {
  const [closedGroups, setClosedGroups] = useState<Record<NavGroup['id'], boolean>>({
    monitor: false,
    optimize: false,
    maintain: false
  });
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const activeSidebarId = resolveSidebarActiveId(route);

  // Garante que o grupo da rota ativa fique expandido quando a navegação ocorre pela bandeja ou outro módulo
  useEffect(() => {
    const activeGroup = findGroupForRoute(route);
    if (activeGroup) {
      setClosedGroups((prev) => (prev[activeGroup] ? { ...prev, [activeGroup]: false } : prev));
    }
  }, [route]);

  useEffect(() => {
    if (!collapsed) setTooltip(null);
  }, [collapsed]);

  const toggleGroup = (id: NavGroup['id']) => {
    setClosedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const showTooltip = (el: HTMLElement, label: string) => {
    if (!collapsed) return;
    const rect = el.getBoundingClientRect();
    setTooltip({
      label,
      top: rect.top + rect.height / 2,
      left: rect.right + 10
    });
  };

  const handleMouseEnter = (label: string) => (e: MouseEvent<HTMLButtonElement>) => {
    showTooltip(e.currentTarget, label);
  };

  const handleFocus = (label: string) => (e: FocusEvent<HTMLButtonElement>) => {
    showTooltip(e.currentTarget, label);
  };

  const hideTooltip = () => setTooltip(null);

  const overviewItem = NAV_BY_ID.overview;
  const footerItems = NAV_FOOTER_IDS.map((id) => NAV_BY_ID[id]);

  const renderNavButton = (item: NavItem) => {
    const Icon = item.icon;
    const isActive = activeSidebarId === item.id;
    const displayLabel = item.sidebarLabel ?? item.label;

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onSelectRoute(item.id)}
        onMouseEnter={handleMouseEnter(displayLabel)}
        onMouseLeave={hideTooltip}
        onFocus={handleFocus(displayLabel)}
        onBlur={hideTooltip}
        aria-current={isActive ? 'page' : undefined}
        aria-label={displayLabel}
        title={collapsed ? displayLabel : undefined}
        className={`cs-nav-btn cs-focus-ring w-full flex items-center text-left text-[12.5px] cursor-pointer ${
          collapsed ? 'justify-center px-0 py-2' : 'gap-2.5 px-3 py-1.5'
        }`}
      >
        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
        {!collapsed && <span className="truncate flex-1 font-medium">{displayLabel}</span>}
      </button>
    );
  };

  const isDarkTheme = theme === 'dark';

  return (
    <>
      <aside
        aria-label="Navegação principal"
        className="h-full flex flex-col shrink-0 bg-[var(--bg-base)] border-r border-[var(--border-subtle)] overflow-hidden transition-[width] duration-150"
        style={{ width: collapsed ? 56 : 228 }}
      >
        {/* Topo: marca CoreShift + recolher/expandir */}
        <div
          className={`shrink-0 h-12 flex items-center border-b border-[var(--border-subtle)] ${
            collapsed ? 'justify-center px-1.5' : 'justify-between px-3'
          }`}
        >
          {!collapsed && (
            <div className="flex items-center gap-2 min-w-0">
              <div
                className="w-6 h-6 rounded-[var(--radius-control)] flex items-center justify-center shrink-0 cs-display font-bold text-[12.5px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                aria-hidden="true"
              >
                CS
              </div>
              <span className="cs-display font-semibold text-[17px] leading-none text-[var(--text-primary)] truncate">
                CoreShift
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleCollapse}
            onMouseEnter={handleMouseEnter(collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral')}
            onMouseLeave={hideTooltip}
            onFocus={handleFocus(collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral')}
            onBlur={hideTooltip}
            aria-label={collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
            className="cs-focus-ring p-1.5 rounded-[var(--radius-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Centro: Visão geral + grupos por intenção */}
        <nav
          aria-label="Módulos do CoreShift"
          className="min-h-0 flex-1 overflow-y-auto px-2 py-2.5 space-y-3"
          onScroll={hideTooltip}
        >
          <div>{renderNavButton(overviewItem)}</div>

          {NAV_GROUPS.map((group) => {
            const isClosed = !collapsed && closedGroups[group.id];
            const items = group.itemIds.map((id) => NAV_BY_ID[id]);

            return (
              <section key={group.id} aria-label={group.label} className="space-y-0.5">
                {collapsed ? (
                  <div
                    className="mx-2 my-1.5 h-px bg-[var(--border-subtle)]"
                    role="separator"
                    aria-hidden="true"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={!isClosed}
                    className="cs-focus-ring w-full flex items-center justify-between px-2.5 py-1 rounded-[var(--radius-control)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
                  >
                    <span className="truncate">{group.label}</span>
                    {isClosed ? (
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                )}

                {!isClosed && <div className="space-y-0.5">{items.map(renderNavButton)}</div>}
              </section>
            );
          })}
        </nav>

        {/* Rodapé fixo: Restauração, Configurações, ações utilitárias e versão */}
        <div className="shrink-0 p-2 border-t border-[var(--border-subtle)] space-y-1">
          <div className="space-y-0.5">{footerItems.map(renderNavButton)}</div>

          <div
            className={`pt-1.5 mt-1 border-t border-[var(--border-subtle)] flex items-center ${
              collapsed ? 'flex-col gap-1' : 'justify-between px-1'
            }`}
          >
            <div className={`flex items-center ${collapsed ? 'flex-col gap-1' : 'gap-1'}`}>
              <button
                type="button"
                onClick={onRefreshSystemInfo}
                disabled={loadingSystem}
                onMouseEnter={handleMouseEnter('Atualizar inventário de hardware')}
                onMouseLeave={hideTooltip}
                onFocus={handleFocus('Atualizar inventário de hardware')}
                onBlur={hideTooltip}
                aria-label="Atualizar inventário de hardware"
                title="Atualizar inventário de hardware"
                className="cs-focus-ring p-1.5 rounded-[var(--radius-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-45 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingSystem ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onToggleTheme}
                onMouseEnter={handleMouseEnter(isDarkTheme ? 'Alternar para tema claro' : 'Alternar para tema escuro')}
                onMouseLeave={hideTooltip}
                onFocus={handleFocus(isDarkTheme ? 'Alternar para tema claro' : 'Alternar para tema escuro')}
                onBlur={hideTooltip}
                aria-label={isDarkTheme ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
                title={isDarkTheme ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
                className="cs-focus-ring p-1.5 rounded-[var(--radius-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {isDarkTheme ? (
                  <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </div>

            {!collapsed && version && (
              <span
                className="text-[11px] text-[var(--text-muted)] tabular-nums pr-1"
                title={`CoreShift v${version}`}
              >
                v{version}
              </span>
            )}
          </div>
        </div>
      </aside>

      {/* Tooltip acessível para o modo recolhido (hover e foco por teclado) */}
      {collapsed && tooltip && (
        <div
          role="tooltip"
          className="fixed z-50 pointer-events-none px-2.5 py-1 rounded-[var(--radius-control)] text-[12.5px] font-medium whitespace-nowrap border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
          style={{
            top: tooltip.top,
            left: tooltip.left,
            transform: 'translateY(-50%)'
          }}
        >
          {tooltip.label}
        </div>
      )}
    </>
  );
}
