import type { EssentialAppId, EssentialCatalogDefinition } from '@shared/types/essentials';

/**
 * Canal oficial da Microsoft para obter o Instalador de Aplicativo (WinGet).
 */
export const WINGET_OFFICIAL_URL = 'https://apps.microsoft.com/detail/9NBLGGH4NNS1';

/**
 * Aplicativos excluídos intencionalmente do catálogo e da fila
 * (já instalados pelo autounattend; continuam no inventário normal quando detectados).
 */
export const EXCLUDED_AUTOUNATTEND_APPS = ['WinRAR', 'Google Chrome', 'VLC'] as const;

/**
 * Catálogo fechado de aplicativos essenciais autorizados no backend.
 * IDs e fonte confirmados diretamente no repositório oficial WinGet.
 */
export const ESSENTIAL_APPS_CATALOG: readonly EssentialCatalogDefinition[] = [
  {
    id: 'steam',
    name: 'Steam',
    category: 'Jogos',
    publisher: 'Valve Corporation',
    wingetId: 'Valve.Steam',
    source: 'winget',
    description: 'Plataforma digital de jogos da Valve.'
  },
  {
    id: 'discord',
    name: 'Discord',
    category: 'Comunicação',
    publisher: 'Discord Inc.',
    wingetId: 'Discord.Discord',
    source: 'winget',
    description: 'Comunicação por voz, vídeo e texto.'
  },
  {
    id: 'lightshot',
    name: 'Lightshot',
    category: 'Captura de tela',
    publisher: 'Skillbrains',
    wingetId: 'Skillbrains.Lightshot',
    source: 'winget',
    description: 'Ferramenta leve para captura e anotação rápida de tela.'
  },
  {
    id: '7zip',
    name: '7-Zip',
    category: 'Utilitários',
    publisher: 'Igor Pavlov',
    wingetId: '7zip.7zip',
    source: 'winget',
    description: 'Compactador e extrator de arquivos de código aberto.'
  }
] as const;

export const ESSENTIAL_CATALOG_BY_ID: Readonly<Record<EssentialAppId, EssentialCatalogDefinition>> =
  Object.fromEntries(ESSENTIAL_APPS_CATALOG.map((item) => [item.id, item])) as Record<
    EssentialAppId,
    EssentialCatalogDefinition
  >;

export const ALL_ESSENTIAL_APP_IDS: readonly EssentialAppId[] = ESSENTIAL_APPS_CATALOG.map((i) => i.id);
