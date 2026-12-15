import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  AppWindow,
  BatteryCharging,
  Clock,
  Copy,
  Cpu,
  Gauge,
  Gamepad2,
  HardDrive,
  History,
  LayoutDashboard,
  ListTree,
  MemoryStick,
  Monitor,
  Network,
  PackageX,
  Power,
  ServerCog,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
  Trash2,
  Usb,
  Wrench
} from 'lucide-react';

export type HardwareTabId = 'cpu' | 'gpu' | 'memory' | 'storage';
export type CleanupTabId = 'assisted' | 'deep-preview' | 'storage-analysis' | 'duplicates';

export type RouteId =
  | 'overview'
  | 'hardware'
  | 'optimizations'
  | 'gaming'
  | HardwareTabId
  | 'network'
  | 'processes'
  | 'services'
  | 'startup'
  | 'apps'
  | 'drivers'
  | 'debloat'
  | 'cleanup'
  | 'duplicates'
  | 'privacy'
  | 'power'
  | 'tools'
  | 'diagnostics'
  | 'benchmarks'
  | 'history'
  | 'settings';

export interface NavItem {
  id: RouteId;
  /** Título completo exibido no cabeçalho da página. */
  label: string;
  /** Rótulo curto opcional usado apenas no menu lateral (ex.: "Restauração"). */
  sidebarLabel?: string;
  icon: LucideIcon;
  available: boolean;
  plannedVersion?: string;
  plannedSummary?: string;
}

export const HARDWARE_TAB_IDS: readonly HardwareTabId[] = ['cpu', 'gpu', 'memory', 'storage'];
export const CLEANUP_REDIRECT_IDS: readonly RouteId[] = ['duplicates'];

export function isHardwareRoute(route: RouteId): boolean {
  return route === 'hardware' || (HARDWARE_TAB_IDS as readonly string[]).includes(route);
}

export function resolveHardwareTab(route: RouteId): HardwareTabId {
  if ((HARDWARE_TAB_IDS as readonly string[]).includes(route)) {
    return route as HardwareTabId;
  }
  return 'cpu';
}

/**
 * Catálogo completo de rotas válidas do CoreShift (incluindo os RouteIds legados
 * `cpu`, `gpu`, `memory` e `storage`, que abrem a aba correspondente na tela Hardware).
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { id: 'overview', label: 'Visão geral', icon: LayoutDashboard, available: true },
  { id: 'hardware', label: 'Hardware', icon: Cpu, available: true },
  { id: 'optimizations', label: 'Otimizações', icon: SlidersHorizontal, available: true },
  { id: 'gaming', label: 'Gaming', icon: Gamepad2, available: true },
  { id: 'cpu', label: 'Hardware', icon: Cpu, available: true },
  { id: 'gpu', label: 'Hardware', icon: Monitor, available: true },
  { id: 'memory', label: 'Hardware', icon: MemoryStick, available: true },
  { id: 'storage', label: 'Hardware', icon: HardDrive, available: true },
  { id: 'network', label: 'Rede e internet', icon: Network, available: true },
  { id: 'processes', label: 'Processos', icon: ListTree, available: true },
  { id: 'services', label: 'Serviços', icon: ServerCog, available: true },
  { id: 'startup', label: 'Inicialização', icon: Power, available: true },
  { id: 'apps', label: 'Aplicativos', icon: AppWindow, available: true },
  { id: 'drivers', label: 'Drivers', icon: Usb, available: true },
  { id: 'debloat', label: 'Debloat', icon: PackageX, available: true },
  { id: 'cleanup', label: 'Limpeza', icon: Trash2, available: true },
  { id: 'duplicates', label: 'Limpeza', icon: Copy, available: true },
  { id: 'privacy', label: 'Privacidade', icon: Shield, available: true },
  { id: 'power', label: 'Energia', icon: BatteryCharging, available: true },
  { id: 'tools', label: 'Ferramentas', icon: Wrench, available: true },
  { id: 'diagnostics', label: 'Diagnóstico', icon: Stethoscope, available: true },
  { id: 'benchmarks', label: 'Benchmarks', icon: Gauge, available: true },
  { id: 'history', label: 'Histórico e restauração', sidebarLabel: 'Restauração', icon: History, available: true },
  { id: 'settings', label: 'Configurações', icon: Settings, available: true }
];

export interface NavGroup {
  id: 'monitor' | 'optimize' | 'maintain';
  label: string;
  itemIds: readonly RouteId[];
}

/**
 * Grupos do menu lateral organizados por intenção do usuário.
 */
export const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: 'monitor',
    label: 'Monitorar',
    itemIds: ['hardware', 'network', 'processes', 'diagnostics', 'benchmarks']
  },
  {
    id: 'optimize',
    label: 'Otimizar',
    itemIds: ['optimizations', 'gaming', 'power', 'privacy', 'services', 'startup']
  },
  {
    id: 'maintain',
    label: 'Limpar e manter',
    itemIds: ['cleanup', 'debloat', 'apps', 'drivers', 'tools']
  }
];

export const NAV_FOOTER_IDS: readonly RouteId[] = ['history', 'settings'];

export const NAV_BY_ID: Readonly<Record<RouteId, NavItem>> = Object.fromEntries(
  NAV_ITEMS.map((item) => [item.id, item])
) as Record<RouteId, NavItem>;

export function resolveSidebarActiveId(route: RouteId): RouteId {
  if (isHardwareRoute(route)) return 'hardware';
  if (route === 'duplicates') return 'cleanup';
  return route;
}

export function findGroupForRoute(route: RouteId): NavGroup['id'] | null {
  const sidebarId = resolveSidebarActiveId(route);
  for (const g of NAV_GROUPS) {
    if (g.itemIds.includes(sidebarId)) return g.id;
  }
  return null;
}

export function isValidRouteId(route: string): route is RouteId {
  return Object.prototype.hasOwnProperty.call(NAV_BY_ID, route);
}

// Mantém imports úteis para outros componentes caso necessários
export const EXTRA_ICONS = { Activity, Clock, Sparkles };
