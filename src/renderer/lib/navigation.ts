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
    available: false,
    plannedVersion: '0.4.0',
    plannedSummary: 'Detecção de jogos (Steam, Epic, Xbox, GOG, EA, Ubisoft, Battle.net), perfis por jogo e diagnóstico de latência.'
  },
  { id: 'cpu', label: 'Processador', icon: Cpu, available: true },
  { id: 'gpu', label: 'Placa de vídeo', icon: Monitor, available: true },
  { id: 'memory', label: 'Memória RAM', icon: MemoryStick, available: true },
  { id: 'storage', label: 'Armazenamento', icon: HardDrive, available: true },
  {
    id: 'network',
    label: 'Rede e internet',
    icon: Network,
    available: false,
    plannedVersion: '0.5.0',
    plannedSummary: 'Adaptadores, IP, DNS, latência, jitter, perda de pacotes, limpeza de cache DNS e exportação de configurações.'
  },
  {
    id: 'processes',
    label: 'Processos',
    icon: ListTree,
    available: false,
    plannedVersion: '0.3.0',
    plannedSummary: 'Gerenciador avançado de processos com PID, caminho, assinatura digital e proteção de processos críticos.'
  },
  {
    id: 'services',
    label: 'Serviços',
    icon: ServerCog,
    available: false,
    plannedVersion: '0.3.0',
    plannedSummary: 'Inspeção e controle seguro de serviços opcionais do Windows com verificação de dependências.'
  },
  {
    id: 'startup',
    label: 'Inicialização',
    icon: Power,
    available: false,
    plannedVersion: '0.3.0',
    plannedSummary: 'Gerenciamento de aplicativos e tarefas agendadas executadas ao iniciar o Windows.'
  },
  {
    id: 'apps',
    label: 'Aplicativos',
    icon: AppWindow,
    available: false,
    plannedVersion: '0.3.0',
    plannedSummary: 'Inventário de aplicativos tradicionais, Microsoft Store, provisionados e recursos opcionais.'
  },
  {
    id: 'debloat',
    label: 'Debloat',
    icon: PackageX,
    available: false,
    plannedVersion: '0.3.0',
    plannedSummary: 'Remoção seletiva de aplicativos opcionais com lista de componentes protegidos e guia de reinstalação.'
  },
  {
    id: 'cleanup',
    label: 'Limpeza',
    icon: Trash2,
    available: false,
    plannedVersion: '0.3.0',
    plannedSummary: 'Análise e limpeza assistida de temporários, caches, Lixeira e arquivos grandes com confirmação prévia.'
  },
  {
    id: 'privacy',
    label: 'Privacidade',
    icon: Shield,
    available: false,
    plannedVersion: '0.2.0',
    plannedSummary: 'Central dedicada de privacidade integrada ao motor de otimizações com backup e reversão.'
  },
  {
    id: 'power',
    label: 'Energia',
    icon: BatteryCharging,
    available: false,
    plannedVersion: '0.4.0',
    plannedSummary: 'Gerenciamento de planos de energia, perfis para notebook/desktop e backup de esquemas.'
  },
  {
    id: 'tools',
    label: 'Ferramentas',
    icon: Wrench,
    available: false,
    plannedVersion: '0.5.0',
    plannedSummary: 'Atalhos administrativos seguros, verificação de integridade do sistema (SFC/DISM assistido) e utilitários.'
  },
  {
    id: 'diagnostics',
    label: 'Diagnóstico',
    icon: Stethoscope,
    available: false,
    plannedVersion: '0.5.0',
    plannedSummary: 'Diagnóstico integrado de gargalos, sensores, TRIM, BIOS/UEFI, XMP/EXPO e Resizable BAR.'
  },
  {
    id: 'benchmarks',
    label: 'Benchmarks',
    icon: Gauge,
    available: false,
    plannedVersion: '0.5.0',
    plannedSummary: 'Testes controlados de CPU, memória e armazenamento com métricas reais e comparação antes/depois.'
  },
  { id: 'history', label: 'Histórico e restauração', icon: History, available: true },
  { id: 'settings', label: 'Configurações', icon: Settings, available: true }
];

// Mantém imports úteis para outros componentes caso necessários
export const EXTRA_ICONS = { Activity, Clock, Sparkles };
