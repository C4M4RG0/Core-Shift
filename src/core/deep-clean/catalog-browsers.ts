import type { DeepCleanRule } from '@shared/types/deep-clean';

export const BROWSER_CATALOG_VERSION = '1.2.0';

/**
 * Exclusões obrigatórias para navegadores baseados em Chromium:
 * garantem que senhas, cookies, autofill, favoritos, histórico, sessões e extensões nunca entrem na varredura.
 */
const CHROMIUM_PROTECTED_EXCLUDES: readonly string[] = [
  '**/Login Data*',
  '**/Cookies*',
  '**/Web Data*',
  '**/Bookmarks*',
  '**/History*',
  '**/Preferences',
  '**/Secure Preferences',
  '**/Local State',
  '**/Sessions/**',
  '**/Session Storage/**',
  '**/IndexedDB/**',
  '**/Extensions/**',
  '**/Local Extension Settings/**'
];

/** Padrões seguros de cache multi-perfil (Default, Profile 1, Profile 2, etc.) em Chromium padrão. */
const CHROMIUM_MULTIPROFILE_CACHE_INCLUDES: readonly string[] = [
  '*/Cache/Cache_Data/**',
  '*/Code Cache/**',
  '*/GPUCache/**',
  '*/GrShaderCache/**',
  '*/ShaderCache/**',
  '*/DawnCache/**',
  '*/DawnGraphiteCache/**',
  '*/DawnWebGPUCache/**',
  '*/Service Worker/CacheStorage/**',
  'GrShaderCache/**',
  'ShaderCache/**'
];

/** Padrões seguros de cache para Opera / Opera GX (perfil na raiz da pasta Stable). */
const OPERA_CACHE_INCLUDES: readonly string[] = [
  'Cache/Cache_Data/**',
  'Code Cache/**',
  'GPUCache/**',
  'GrShaderCache/**',
  'ShaderCache/**',
  'DawnCache/**',
  'System Cache/**',
  'Service Worker/CacheStorage/**'
];

const FIREFOX_PROTECTED_EXCLUDES: readonly string[] = [
  '**/logins.json',
  '**/key4.db',
  '**/cert9.db',
  '**/cookies.sqlite*',
  '**/places.sqlite*',
  '**/formhistory.sqlite*',
  '**/prefs.js',
  '**/sessionstore*',
  '**/extensions*'
];

function makeChromiumBrowserRules(params: {
  slug: string;
  label: string;
  userDataRoot: string;
  operaLayout?: boolean;
}): DeepCleanRule[] {
  const cacheRule: DeepCleanRule = {
    id: `browser.${params.slug}.caches`,
    name: `${params.label} — Caches de mídia, GPU e código`,
    description: `Caches regeneráveis de páginas, imagens, GPU/shaders e Code Cache em todos os perfis do ${params.label}.`,
    category: 'browsers',
    origin: 'coreshift-native',
    license: 'CoreShift-Internal',
    version: BROWSER_CATALOG_VERSION,
    validationState: 'verified',
    detectConditions: [params.userDataRoot],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    allowedRoots: [params.userDataRoot],
    includePatterns: params.operaLayout ? [...OPERA_CACHE_INCLUDES] : [...CHROMIUM_MULTIPROFILE_CACHE_INCLUDES],
    excludePatterns: [...CHROMIUM_PROTECTED_EXCLUDES],
    minAgeHours: 0,
    requiresAdmin: false,
    risk: 'safe',
    sideEffects: `Preserva integralmente senhas, autofill, cookies, sessões ativas, histórico, favoritos e extensões do ${params.label}. Feche o navegador para evitar arquivos bloqueados.`,
    recoveryMode: 'auto-regenerated-cache',
    recoveryNote: `Recriado automaticamente pelo ${params.label} ao navegar.`,
    maxDepth: 8
  };

  const crashRule: DeepCleanRule = {
    id: `browser.${params.slug}.crashes`,
    name: `${params.label} — Relatórios de falha (Crashpad)`,
    description: `Despejos antigos de travamento do ${params.label} em Crashpad/reports.`,
    category: 'browsers',
    origin: 'coreshift-native',
    license: 'CoreShift-Internal',
    version: BROWSER_CATALOG_VERSION,
    validationState: 'verified',
    detectConditions: [`${params.userDataRoot}\\Crashpad\\reports`],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    allowedRoots: [`${params.userDataRoot}\\Crashpad\\reports`],
    includePatterns: ['**'],
    excludePatterns: [...CHROMIUM_PROTECTED_EXCLUDES],
    minAgeHours: 24,
    requiresAdmin: false,
    risk: 'safe',
    sideEffects: 'Remove apenas relatórios de falha com mais de 24 horas; sem impacto em perfis ou sessões.',
    recoveryMode: 'irreversible-confirm-required',
    recoveryNote: 'Relatórios antigos de falha não afetam o navegador.',
    maxDepth: 4
  };

  return [cacheRule, crashRule];
}

/**
 * Regras verificadas para os 7 navegadores da Rodada 4.2:
 * Chrome, Edge, Firefox, Brave, Opera, Opera GX e Vivaldi.
 */
export const DEEP_CLEAN_BROWSER_RULES: readonly DeepCleanRule[] = [
  ...makeChromiumBrowserRules({
    slug: 'chrome',
    label: 'Google Chrome',
    userDataRoot: '%LOCALAPPDATA%\\Google\\Chrome\\User Data'
  }),
  ...makeChromiumBrowserRules({
    slug: 'edge',
    label: 'Microsoft Edge',
    userDataRoot: '%LOCALAPPDATA%\\Microsoft\\Edge\\User Data'
  }),
  ...makeChromiumBrowserRules({
    slug: 'brave',
    label: 'Brave Browser',
    userDataRoot: '%LOCALAPPDATA%\\BraveSoftware\\Brave-Browser\\User Data'
  }),
  ...makeChromiumBrowserRules({
    slug: 'vivaldi',
    label: 'Vivaldi',
    userDataRoot: '%LOCALAPPDATA%\\Vivaldi\\User Data'
  }),
  ...makeChromiumBrowserRules({
    slug: 'opera',
    label: 'Opera',
    userDataRoot: '%LOCALAPPDATA%\\Opera Software\\Opera Stable',
    operaLayout: true
  }),
  ...makeChromiumBrowserRules({
    slug: 'opera-gx',
    label: 'Opera GX',
    userDataRoot: '%LOCALAPPDATA%\\Opera Software\\Opera GX Stable',
    operaLayout: true
  }),

  // ======================== Mozilla Firefox (multi-perfil) ========================
  {
    id: 'browser.firefox.caches',
    name: 'Mozilla Firefox — Caches de mídia, startup e shaders',
    description: 'Caches regeneráveis (cache2, startupCache, shader-cache e thumbnails) em todos os perfis locais do Firefox.',
    category: 'browsers',
    origin: 'coreshift-native',
    license: 'CoreShift-Internal',
    version: BROWSER_CATALOG_VERSION,
    validationState: 'verified',
    detectConditions: ['%LOCALAPPDATA%\\Mozilla\\Firefox\\Profiles'],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    allowedRoots: ['%LOCALAPPDATA%\\Mozilla\\Firefox\\Profiles'],
    includePatterns: ['*/cache2/**', '*/startupCache/**', '*/shader-cache/**', '*/thumbnails/**'],
    excludePatterns: [...FIREFOX_PROTECTED_EXCLUDES],
    minAgeHours: 0,
    requiresAdmin: false,
    risk: 'safe',
    sideEffects: 'Preserva integralmente senhas (logins.json/key4.db), cookies, histórico, favoritos (places.sqlite), sessões e extensões do Firefox.',
    recoveryMode: 'auto-regenerated-cache',
    recoveryNote: 'Recriado automaticamente pelo Mozilla Firefox ao navegar.',
    maxDepth: 8
  },
  {
    id: 'browser.firefox.crashes',
    name: 'Mozilla Firefox — Relatórios de falha',
    description: 'Relatórios antigos de travamento armazenados em Mozilla\\Firefox\\Crash Reports.',
    category: 'browsers',
    origin: 'coreshift-native',
    license: 'CoreShift-Internal',
    version: BROWSER_CATALOG_VERSION,
    validationState: 'verified',
    detectConditions: ['%APPDATA%\\Mozilla\\Firefox\\Crash Reports'],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    allowedRoots: ['%APPDATA%\\Mozilla\\Firefox\\Crash Reports'],
    includePatterns: ['pending/**', 'submitted/**'],
    excludePatterns: [...FIREFOX_PROTECTED_EXCLUDES],
    minAgeHours: 24,
    requiresAdmin: false,
    risk: 'safe',
    sideEffects: 'Remove apenas relatórios de falha antigos; não afeta perfis, senhas ou sessões.',
    recoveryMode: 'irreversible-confirm-required',
    recoveryNote: 'Relatórios antigos de travamento não são necessários para uso normal.',
    maxDepth: 4
  }
];
