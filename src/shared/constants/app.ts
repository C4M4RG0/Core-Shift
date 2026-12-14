import type { AppSettings } from '../types/app';

export const APP_NAME = 'CoreShift';
export const APP_ID = 'app.coreshift.desktop';
export const APP_PROTOCOL = 'app';
export const APP_HOST = 'coreshift';

export const DEFAULT_ACCENT = '#6EA8FE';

/**
 * Paleta de acento de interação (foco, seleção e links).
 * Verde, Âmbar e Vermelho são reservados exclusivamente para risco e estado.
 */
export const ACCENT_PALETTE = [
  { id: 'blue', label: 'Azul', value: '#6EA8FE' },
  { id: 'indigo', label: 'Índigo', value: '#818cf8' },
  { id: 'violet', label: 'Violeta', value: '#a78bfa' },
  { id: 'pink', label: 'Rosa', value: '#f472b6' },
  { id: 'slate', label: 'Grafite azulado', value: '#94a3b8' }
] as const;

const REMOVED_ACCENTS = new Set([
  '#2dd4bf', // antigo padrão ciano
  '#4ade80', // verde (colide com risco Segura)
  '#f5a524', // âmbar (colide com risco Moderada)
  '#f43f5e'  // vermelho (colide com risco Experimental)
]);

/**
 * Migra configurações de acento antigas: o antigo padrão (#2dd4bf) e as cores
 * removidas por colidirem com risco (verde, âmbar, vermelho) passam para o novo padrão.
 * Outras escolhas personalizadas do usuário são preservadas.
 */
export function migrateAccentColor(rawAccent: unknown): string {
  if (typeof rawAccent !== 'string') return DEFAULT_ACCENT;
  const trimmed = rawAccent.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(trimmed)) return DEFAULT_ACCENT;
  if (REMOVED_ACCENTS.has(trimmed.toLowerCase())) return DEFAULT_ACCENT;
  return trimmed;
}

export const MONITOR_INTERVALS_MS = [500, 1000, 2000, 5000, 10000] as const;
export const HISTORY_POINTS_OPTIONS = [60, 120, 300] as const;

export const DEFAULT_SETTINGS: AppSettings = {
  schemaVersion: 1,
  language: 'pt-BR',
  theme: 'dark',
  accent: DEFAULT_ACCENT,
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
  'catalog.update.microsoft.com',
  'devblogs.microsoft.com',
  'support.xbox.com',
  'www.amd.com',
  'drivers.amd.com',
  'www.nvidia.com',
  'www.intel.com',
  'downloadmirror.intel.com',
  'www.realtek.com',
  'www.qualcomm.com',
  'www.mediatek.com',
  'www.asus.com',
  'rog.asus.com',
  'www.gigabyte.com',
  'www.msi.com',
  'www.asrock.com',
  'www.dell.com',
  'pcsupport.lenovo.com',
  'support.hp.com',
  'www.acer.com',
  'www.logitechg.com',
  'www.logitech.com',
  'support.logi.com',
  'download01.logi.com',
  'www.razer.com',
  'mysupport.razer.com',
  'rzr.to',
  'en.akkogear.com',
  'web.akkogear.com',
  'www.aulastar.com',
  'aulagear.com',
  'attackshark.com',
  'www.redragonzone.com',
  'redragonshop.com',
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
