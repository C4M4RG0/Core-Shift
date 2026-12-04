import type { AppSettings } from '../types/app';

export const APP_NAME = 'CoreShift';
export const APP_ID = 'app.coreshift.desktop';
export const APP_PROTOCOL = 'app';
export const APP_HOST = 'coreshift';

export const ACCENT_PALETTE = [
  { id: 'teal', label: 'Ciano', value: '#2dd4bf' },
  { id: 'blue', label: 'Azul', value: '#4f8cff' },
  { id: 'violet', label: 'Violeta', value: '#8b5cf6' },
  { id: 'green', label: 'Verde', value: '#4ade80' },
  { id: 'amber', label: 'Âmbar', value: '#f5a524' },
  { id: 'red', label: 'Vermelho', value: '#f43f5e' },
  { id: 'pink', label: 'Rosa', value: '#ec4899' }
] as const;

export const MONITOR_INTERVALS_MS = [500, 1000, 2000, 5000, 10000] as const;
export const HISTORY_POINTS_OPTIONS = [60, 120, 300] as const;

export const DEFAULT_SETTINGS: AppSettings = {
  schemaVersion: 1,
  language: 'pt-BR',
  theme: 'dark',
  accent: '#2dd4bf',
  monitorIntervalMs: 1000,
  historyPoints: 120,
  sidebarCollapsed: false,
  closeToTray: true,
  startMinimized: false,
  reducedMotion: false,
  backgroundAlertsEnabled: false
};

/** Domínios que podem ser abertos no navegador externo (referências técnicas). */
export const EXTERNAL_URL_ALLOWLIST = [
  'apps.microsoft.com',
  'learn.microsoft.com',
  'support.microsoft.com',
  'devblogs.microsoft.com',
  'support.xbox.com',
  'www.amd.com',
  'drivers.amd.com',
  'www.nvidia.com',
  'www.electronjs.org',
  'github.com'
] as const;

/** URIs oficiais de páginas de configuração do Windows permitidas na verificação de proteções. */
export const ALLOWED_WINDOWS_SETTINGS_URIS = [
  'windowsdefender://threat',
  'windowsdefender://network',
  'ms-settings:windowsdefender',
  'ms-settings:deviceencryption',
  'ms-settings:privacy'
] as const;

export type WindowsSettingsUri = (typeof ALLOWED_WINDOWS_SETTINGS_URIS)[number];
