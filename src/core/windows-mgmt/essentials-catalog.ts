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
  },
  {
    id: 'cpuz',
    name: 'CPU-Z',
    category: 'Hardware',
    publisher: 'CPUID',
    wingetId: 'CPUID.CPU-Z',
    source: 'winget',
    description: 'Diagnóstico detalhado de processador, placa-mãe e memória RAM.'
  },
  {
    id: 'hydra',
    name: 'Hydra Launcher',
    category: 'Jogos',
    publisher: 'Hydra Launcher',
    wingetId: 'HydraLauncher.Hydra',
    source: 'winget',
    description: 'Gerenciador e launcher de biblioteca de jogos.'
  },
  {
    id: 'radmin-vpn',
    name: 'Radmin VPN',
    category: 'Rede',
    publisher: 'Famatech',
    wingetId: 'Famatech.RadminVPN',
    source: 'winget',
    description: 'VPN gratuita para criar redes locais virtuais (LAN) seguras.'
  },
  {
    id: 'vscode',
    name: 'Visual Studio Code',
    category: 'Desenvolvimento',
    publisher: 'Microsoft Corporation',
    wingetId: 'Microsoft.VisualStudioCode',
    source: 'winget',
    description: 'Editor de código leve e extensível da Microsoft.'
  },
  {
    id: 'git',
    name: 'Git',
    category: 'Desenvolvimento',
    publisher: 'The Git Development Community',
    wingetId: 'Git.Git',
    source: 'winget',
    description: 'Sistema de controle de versão distribuído para projetos e repositórios.'
  },
  {
    id: 'office-365',
    name: 'Microsoft 365 (Office)',
    category: 'Produtividade',
    publisher: 'Microsoft Corporation',
    wingetId: 'Microsoft.Office',
    source: 'winget',
    description: 'Pacote Microsoft 365 Apps (Word, Excel, PowerPoint e Outlook).'
  },
  {
    id: 'riot-games',
    name: 'Riot Games (Riot Client)',
    category: 'Jogos',
    publisher: 'Riot Games',
    wingetId: 'RiotGames.Valorant.BR',
    source: 'winget',
    description: 'Instala o cliente oficial da Riot Games (pacote oficial BR).'
  },
  {
    id: 'java',
    name: 'Java (JRE 8)',
    category: 'Runtimes',
    publisher: 'Oracle',
    wingetId: 'Oracle.JavaRuntimeEnvironment',
    source: 'winget',
    description: 'Ambiente de execução oficial Oracle Java Runtime Environment.'
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    category: 'Inteligência Artificial',
    publisher: 'OpenAI',
    wingetId: 'OpenAI.ChatGPT',
    source: 'winget',
    description: 'Aplicativo oficial do ChatGPT para Windows.'
  },
  {
    id: 'claude',
    name: 'Claude',
    category: 'Inteligência Artificial',
    publisher: 'Anthropic',
    wingetId: 'Anthropic.Claude',
    source: 'winget',
    description: 'Aplicativo oficial do Claude para Windows.'
  },
  {
    id: 'opera-gx',
    name: 'Opera GX',
    category: 'Navegadores',
    publisher: 'Opera Software',
    wingetId: 'Opera.OperaGX',
    source: 'winget',
    description: 'Navegador Opera GX com limitadores integrados de CPU, RAM e rede.'
  },
  {
    id: 'spotify',
    name: 'Spotify',
    category: 'Mídia',
    publisher: 'Spotify AB',
    wingetId: 'Spotify.Spotify',
    source: 'winget',
    description: 'Aplicativo oficial de streaming de música e podcasts.'
  },
  {
    id: 'adobe-reader',
    name: 'Adobe Acrobat Reader (64-bit)',
    category: 'Produtividade',
    publisher: 'Adobe Inc.',
    wingetId: 'Adobe.Acrobat.Reader.64-bit',
    source: 'winget',
    description: 'Leitor oficial de documentos PDF da Adobe.'
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    category: 'Comunicação',
    publisher: 'WhatsApp Inc.',
    wingetId: '9NKSQGP7F2NH',
    source: 'msstore',
    description: 'Aplicativo oficial do WhatsApp para Windows via Microsoft Store.'
  }
] as const;

export const ESSENTIAL_CATALOG_BY_ID: Readonly<Record<EssentialAppId, EssentialCatalogDefinition>> =
  Object.fromEntries(ESSENTIAL_APPS_CATALOG.map((item) => [item.id, item])) as Record<
    EssentialAppId,
    EssentialCatalogDefinition
  >;

export const ALL_ESSENTIAL_APP_IDS: readonly EssentialAppId[] = ESSENTIAL_APPS_CATALOG.map((i) => i.id);
