import { useEffect, useState, type FocusEvent, type MouseEvent } from 'react';
import { ChevronDown, ChevronRight, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import {
  findGroupForRoute,
  NAV_BY_ID,
  NAV_GROUPS,
  type NavGroup,
  type NavItem,
  type RouteId
} from '@renderer/lib/navigation';

interface SidebarProps {
  route: RouteId;
  collapsed: boolean;
  version: string;
  onSelectRoute: (route: RouteId) => void;
  onToggleCollapse: () => void;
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
  onSelectRoute,
  onToggleCollapse
}: SidebarProps) {
  const [closedGroups, setClosedGroups] = useState<Record<NavGroup['id'], boolean>>({
    performance: false,
    system: false,
    'diagnostics-tools': false
  });
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  // Garante que o grupo da rota ativa fique expandido quando a navegação ocorre pela bandeja ou outro módulo
  useEffect(() => {
    const activeGroup = findGroupForRoute(route);
    if (activeGroup) {
      setClosedGroups((prev) => (prev[activeGroup] ? { ...prev, [activeGroup]: false } : prev));
    }
  }, [route]);

  // Limpa tooltip ao expandir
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
      left: rect.right + 12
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
  const settingsItem = NAV_BY_ID.settings;

  const renderNavButton = (item: NavItem) => {
    const Icon = item.icon;
    const isActive = route === item.id;

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onSelectRoute(item.id)}
        onMouseEnter={handleMouseEnter(item.label)}
        onMouseLeave={hideTooltip}
        onFocus={handleFocus(item.label)}
        onBlur={hideTooltip}
        aria-current={isActive ? 'page' : undefined}
        aria-label={item.label}
        title={collapsed ? item.label : undefined}
        className={`cs-nav-btn cs-focus-ring w-full flex items-center rounded-xl text-left text-[13px] cursor-pointer ${
          collapsed ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-3 py-2'
        }`}
      >
        <Icon
          className="w-4 h-4 shrink-0"
          style={{ color: isActive ? 'var(--accent)' : undefined }}
          aria-hidden="true"
        />
        {!collapsed && <span className="truncate flex-1 font-medium">{item.label}</span>}
      </button>
    );
  };

  return (
    <>
      <aside
        aria-label="Navegação principal"
        className="cs-sidebar-panel h-full flex flex-col shrink-0 rounded-2xl overflow-hidden transition-[width] duration-200"
        style={{ width: collapsed ? 68 : 252 }}
      >
        {/* Topo: marca CoreShift + recolher/expandir */}
        <div
          className={`shrink-0 h-14 flex items-center border-b border-[var(--border-subtle)] ${
            collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
          }`}
        >
          {!collapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 font-bold text-xs tracking-tight"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  border: '1px solid var(--accent-border)',
                  color: 'var(--accent)'
                }}
                aria-hidden="true"
              >
                CS
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-[14px] leading-tight tracking-tight text-[var(--text-primary)] truncate">
                  CoreShift
                </div>
                <div className="text-[11px] text-[var(--text-muted)] leading-tight truncate">
                  Central do Windows
                </div>
              </div>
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
            className="cs-focus-ring p-2 rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Centro: rolagem independente com acesso direto + grupos */}
        <nav
          aria-label="Módulos do CoreShift"
          className="min-h-0 flex-1 overflow-y-auto px-2 py-2.5 space-y-3"
          onScroll={hideTooltip}
        >
          {/* Acesso direto: Visão geral */}
          <div>{renderNavButton(overviewItem)}</div>

          {/* Grupos organizados por assunto */}
          {NAV_GROUPS.map((group) => {
            const isClosed = !collapsed && closedGroups[group.id];
            const items = group.itemIds.map((id) => NAV_BY_ID[id]);

            return (
              <section key={group.id} aria-label={group.label} className="space-y-1">
                {collapsed ? (
                  <div
                    className="mx-3 my-1.5 h-px bg-[var(--border-subtle)]"
                    role="separator"
                    aria-hidden="true"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={!isClosed}
                    className="cs-focus-ring w-full flex items-center justify-between px-2.5 py-1 rounded-lg text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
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

        {/* Rodapé fixo: Configurações + versão real */}
        <div className="shrink-0 p-2 border-t border-[var(--border-subtle)] space-y-1.5">
          {renderNavButton(settingsItem)}

          <div
            className={`flex items-center text-[11px] text-[var(--text-muted)] mono-num ${
              collapsed ? 'justify-center py-0.5' : 'justify-between px-3 py-0.5'
            }`}
            title={`CoreShift v${version}`}
          >
            {!collapsed && <span className="truncate text-[var(--text-muted)]">CoreShift</span>}
            <span>v{version}</span>
          </div>
        </div>
      </aside>

      {/* Tooltip acessível para o modo recolhido (hover e foco por teclado) */}
      {collapsed && tooltip && (
        <div
          role="tooltip"
          className="fixed z-50 pointer-events-none px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-lg"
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
