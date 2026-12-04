import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  AppWindow,
  BatteryCharging,
  Clock,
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

export type RouteId =
  | 'overview'
  | 'optimizations'
  | 'gaming'
  | 'cpu'
  | 'gpu'
  | 'memory'
  | 'storage'
  | 'network'
  | 'processes'
  | 'services'
  | 'startup'
  | 'apps'
  | 'drivers'
  | 'debloat'
  | 'cleanup'
  | 'privacy'
  | 'power'
  | 'tools'
  | 'diagnostics'
  | 'benchmarks'
  | 'history'
  | 'settings';

export interface NavItem {
  id: RouteId;
  label: string;
  icon: LucideIcon;
  available: boolean;
  plannedVersion?: string;
  plannedSummary?: string;
}

/**
 * Os 21 módulos na ordem definida pela especificação do CoreShift.
 * Módulos com `available: false` são claramente identificados como indisponíveis
 * na versão 0.1.0, sem simular funcionalidades ou resultados fictícios.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { id: 'overview', label: 'Visão geral', icon: LayoutDashboard, available: true },
  { id: 'optimizations', label: 'Otimizações', icon: SlidersHorizontal, available: true },
  {
    id: 'gaming',
    label: 'Gaming',
    icon: Gamepad2,
    available: true
  },
  { id: 'cpu', label: 'Processador', icon: Cpu, available: true },
  { id: 'gpu', label: 'Placa de vídeo', icon: Monitor, available: true },
  { id: 'memory', label: 'Memória RAM', icon: MemoryStick, available: true },
  { id: 'storage', label: 'Armazenamento', icon: HardDrive, available: true },
  {
    id: 'network',
    label: 'Rede e internet',
    icon: Network,
    available: true
  },
  { id: 'processes', label: 'Processos', icon: ListTree, available: true },
  { id: 'services', label: 'Serviços', icon: ServerCog, available: true },
  { id: 'startup', label: 'Inicialização', icon: Power, available: true },
  { id: 'apps', label: 'Aplicativos', icon: AppWindow, available: true },
  { id: 'drivers', label: 'Drivers', icon: Usb, available: true },
  { id: 'debloat', label: 'Debloat', icon: PackageX, available: true },
  { id: 'cleanup', label: 'Limpeza', icon: Trash2, available: true },
  {
    id: 'privacy',
    label: 'Privacidade',
    icon: Shield,
    available: true
  },
  {
    id: 'power',
    label: 'Energia',
    icon: BatteryCharging,
    available: true
  },
  {
    id: 'tools',
    label: 'Ferramentas',
    icon: Wrench,
    available: true
  },
  {
    id: 'diagnostics',
    label: 'Diagnóstico',
    icon: Stethoscope,
    available: true
  },
  {
    id: 'benchmarks',
    label: 'Benchmarks',
    icon: Gauge,
    available: true
  },
  { id: 'history', label: 'Histórico e restauração', icon: History, available: true },
  { id: 'settings', label: 'Configurações', icon: Settings, available: true }
];

export interface NavGroup {
  id: 'performance' | 'system' | 'diagnostics-tools';
  label: string;
  itemIds: readonly RouteId[];
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: 'performance',
    label: 'Desempenho',
    itemIds: ['optimizations', 'gaming', 'cpu', 'gpu', 'memory', 'storage', 'network', 'power']
  },
  {
    id: 'system',
    label: 'Sistema',
    itemIds: ['processes', 'services', 'startup', 'apps', 'drivers', 'debloat', 'cleanup', 'privacy']
  },
  {
    id: 'diagnostics-tools',
    label: 'Diagnóstico e ferramentas',
    itemIds: ['tools', 'diagnostics', 'benchmarks', 'history']
  }
];

export const NAV_BY_ID: Readonly<Record<RouteId, NavItem>> = Object.fromEntries(
  NAV_ITEMS.map((item) => [item.id, item])
) as Record<RouteId, NavItem>;

export function findGroupForRoute(route: RouteId): NavGroup['id'] | null {
  for (const g of NAV_GROUPS) {
    if (g.itemIds.includes(route)) return g.id;
  }
  return null;
}

// Mantém imports úteis para outros componentes caso necessários
export const EXTRA_ICONS = { Activity, Clock, Sparkles };
