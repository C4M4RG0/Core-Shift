import type { DebloatCategory, DebloatRisk } from '@shared/types/management';

/**
 * Definição declarativa de um produto/componente rastreado pelo inventário ampliado de Debloat (Etapa 2A).
 *
 * Princípios:
 * - Identificação por nomes técnicos exatos ou prefixos estáveis (nunca apenas por texto traduzido).
 * - Preservação de autenticação, acessibilidade, dados sincronizados, Microsoft Store, WinGet e runtimes.
 */
export interface DebloatCatalogEntry {
  id: string;
  label: string;
  category: DebloatCategory;
  risk: DebloatRisk;
  /** Nomes exatos de pacotes Appx/MSIX (case-insensitive). */
  appxNames?: readonly string[];
  /** Prefixos de pacotes Appx/MSIX (case-insensitive). */
  appxPrefixes?: readonly string[];
  /** Nomes exatos de Optional Features (`Get-WindowsOptionalFeature`). */
  optionalFeatureNames?: readonly string[];
  /** Prefixos de Capabilities (`Get-WindowsCapability`). */
  capabilityPrefixes?: readonly string[];
  /** Padrões de correspondência para entradas Win32 (por nome ou chave de registro). */
  win32Patterns?: readonly RegExp[];
  /** Produto protegido (nunca removível). */
  protected?: boolean;
  protectedReason?: string;
  /** Exige ação individual (dados locais/sincronizados, licença ou reinstalação incerta). */
  requiresIndividualAction?: boolean;
  /** Descontinuado em builds modernos do Windows 11 (ex.: 23H2/24H2). */
  deprecatedInModernWin11?: boolean;
  dependenciesNote?: string;
  alternativeAction?: string;
  reinstallHint?: string;
  /** ID oficial de produto na Microsoft Store (12 caracteres), confirmado em fonte oficial. */
  msStoreId?: string;
  /** Mapeamento opcional por nome de pacote Appx (case-insensitive) quando a entrada agrupa múltiplos apps. */
  msStoreIdsByAppx?: Readonly<Record<string, { msStoreId: string; evidence: string }>>;
  /** Evidência da fonte oficial usada para confirmar `msStoreId` (ex.: URL apps.microsoft.com/detail). */
  msStoreEvidence?: string;
  presetTags?: readonly string[];
}

export const DEBLOAT_CATALOG: readonly DebloatCatalogEntry[] = [
  // ======================== 1. Apps e utilitários ========================
  {
    id: 'app.3d-viewer',
    label: 'Visualizador 3D',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.Microsoft3DViewer'],
    deprecatedInModernWin11: true,
    reinstallHint: 'Microsoft Store (quando ainda publicado para o build atual).',
    presetTags: ['promotional']
  },
  {
    id: 'app.bing-search',
    label: 'Pesquisa Bing',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.BingSearch'],
    dependenciesNote: 'Usado para resultados da Web na caixa de pesquisa do Windows.',
    alternativeAction: 'Você também pode desativar sugestões web na aba Otimizações.',
    reinstallHint: 'Microsoft Store.'
  },
  {
    id: 'app.calculator',
    label: 'Calculadora',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.WindowsCalculator'],
    msStoreId: '9WZDNCRFHVN5',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9wzdncrfhvn5',
    reinstallHint: 'Microsoft Store (Windows Calculator).'
  },
  {
    id: 'app.camera',
    label: 'Câmera',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.WindowsCamera'],
    msStoreId: '9WZDNCRFJBBG',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9wzdncrfjbbg',
    reinstallHint: 'Microsoft Store (Windows Camera).'
  },
  {
    id: 'app.clipchamp',
    label: 'Microsoft Clipchamp',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Clipchamp.Clipchamp'],
    msStoreId: '9P1J8S7CCWWT',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9p1j8s7ccwwt',
    reinstallHint: 'Microsoft Store (Microsoft Clipchamp).',
    presetTags: ['promotional']
  },
  {
    id: 'app.clock',
    label: 'Relógio',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.WindowsAlarms'],
    msStoreId: '9WZDNCRFJ3PR',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9wzdncrfj3pr',
    reinstallHint: 'Microsoft Store (Windows Clock).'
  },
  {
    id: 'app.copilot',
    label: 'Microsoft Copilot',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.Copilot', 'Microsoft.Windows.Ai.Copilot.Provider'],
    msStoreIdsByAppx: {
      'microsoft.copilot': {
        msStoreId: '9NHT9RB2F4HD',
        evidence: 'https://apps.microsoft.com/detail/9nht9rb2f4hd'
      }
    },
    alternativeAction: 'Em builds onde aparece apenas como botão na barra, oculte pelas Configurações da barra de tarefas.',
    reinstallHint: 'Microsoft Store (Microsoft Copilot).'
  },
  {
    id: 'app.cortana',
    label: 'Cortana',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.549981C3F5F10'],
    deprecatedInModernWin11: true,
    reinstallHint: 'Descontinuado pela Microsoft.',
    presetTags: ['promotional']
  },
  {
    id: 'app.dev-home',
    label: 'Dev Home',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.Windows.DevHome'],
    msStoreId: '9N8MHTPHNGVV',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9n8mhtphngvv',
    reinstallHint: 'Microsoft Store (Dev Home).'
  },
  {
    id: 'app.family',
    label: 'Microsoft Family',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['MicrosoftCorporationII.MicrosoftFamily'],
    msStoreId: '9PDJDJS743XF',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9pdjdjs743xf',
    dependenciesNote: 'Evite remover se utilizar controle parental da conta Microsoft.',
    reinstallHint: 'Microsoft Store.'
  },
  {
    id: 'app.feedback-hub',
    label: 'Hub de Feedback',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.WindowsFeedbackHub'],
    msStoreId: '9NBLGGH4R32N',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9nblggh4r32n',
    reinstallHint: 'Microsoft Store (Feedback Hub).',
    presetTags: ['promotional']
  },
  {
    id: 'app.get-help',
    label: 'Obter Ajuda',
    category: 'apps-utilities',
    risk: 'moderate',
    appxNames: ['Microsoft.GetHelp'],
    msStoreId: '9PKDZBMV1H3T',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9pkdzbmv1h3t',
    dependenciesNote: 'No Windows 11 (23H2+), os solucionadores de problemas do sistema foram migrados para o Obter Ajuda.',
    alternativeAction: 'Considere manter instalado ou apenas desafixar do Menu Iniciar.',
    reinstallHint: 'Microsoft Store (Get Help).'
  },
  {
    id: 'app.mail-calendar',
    label: 'Email e Calendário',
    category: 'apps-utilities',
    risk: 'moderate',
    appxNames: ['microsoft.windowscommunicationsapps'],
    requiresIndividualAction: true,
    deprecatedInModernWin11: true,
    dependenciesNote: 'Pode conter contas configuradas localmente; foi substituído pelo novo Outlook.',
    reinstallHint: 'Descontinuado pela Microsoft (substituído pelo Outlook para Windows).'
  },
  {
    id: 'app.maps',
    label: 'Mapas do Windows',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.WindowsMaps'],
    deprecatedInModernWin11: true,
    reinstallHint: 'Descontinuado / Microsoft Store quando disponível.',
    presetTags: ['promotional']
  },
  {
    id: 'app.bing-news',
    label: 'Microsoft Notícias',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.BingNews'],
    msStoreId: '9WZDNCRFHVFW',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9wzdncrfhvfw',
    reinstallHint: 'Microsoft Store.',
    presetTags: ['promotional']
  },
  {
    id: 'app.notepad',
    label: 'Bloco de Notas',
    category: 'apps-utilities',
    risk: 'moderate',
    appxNames: ['Microsoft.WindowsNotepad'],
    capabilityPrefixes: ['Microsoft.Windows.Notepad'],
    msStoreId: '9MSMLRH6LZF3',
    msStoreEvidence: 'https://apps.microsoft.com/detail/windows-notepad/9MSMLRH6LZF3',
    dependenciesNote: 'Editor de texto padrão do Windows (.txt). No Win11 é pacote Appx; no Win10 pode existir como Capability.',
    reinstallHint: 'Microsoft Store (Win11) ou Recursos Opcionais (Win10).'
  },
  {
    id: 'app.onenote',
    label: 'OneNote (UWP)',
    category: 'apps-utilities',
    risk: 'moderate',
    appxNames: ['Microsoft.Office.OneNote'],
    requiresIndividualAction: true,
    dependenciesNote: 'Verifique se seus cadernos estão sincronizados na nuvem antes de remover.',
    reinstallHint: 'Microsoft Store / Microsoft 365.'
  },
  {
    id: 'app.outlook-new',
    label: 'Outlook para Windows (novo)',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.OutlookForWindows'],
    msStoreId: '9NRX63209R7B',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9nrx63209r7b',
    dependenciesNote: 'Distinto do Outlook clássico do Microsoft 365 (Win32).',
    reinstallHint: 'Microsoft Store (Outlook for Windows).'
  },
  {
    id: 'app.paint',
    label: 'Paint',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.Paint'],
    capabilityPrefixes: ['Microsoft.Windows.MSPaint'],
    msStoreId: '9PCFS5B6T72H',
    msStoreEvidence: 'https://apps.microsoft.com/detail/paint/9PCFS5B6T72H',
    dependenciesNote: 'No Windows 11 é pacote Appx; no Windows 10 pode ser Capability.',
    reinstallHint: 'Microsoft Store (Win11) ou Recursos Opcionais (Win10).'
  },
  {
    id: 'app.paint-3d',
    label: 'Paint 3D',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.MSPaint'],
    deprecatedInModernWin11: true,
    reinstallHint: 'Descontinuado pela Microsoft (reinstalação pela Store não garantida).',
    presetTags: ['promotional']
  },
  {
    id: 'app.people',
    label: 'Pessoas',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.People'],
    reinstallHint: 'Microsoft Store.',
    presetTags: ['promotional']
  },
  {
    id: 'app.power-automate',
    label: 'Power Automate',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.PowerAutomateDesktop'],
    msStoreId: '9NFTCH6J7FHV',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9nftch6j7fhv',
    reinstallHint: 'Microsoft Store (Power Automate).'
  },
  {
    id: 'app.quick-assist',
    label: 'Assistência Rápida',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['MicrosoftCorporationII.QuickAssist'],
    capabilityPrefixes: ['App.Support.QuickAssist'],
    msStoreId: '9P7BP5VNWKX5',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9p7bp5vnwkx5',
    reinstallHint: 'Microsoft Store (Win11) ou Recursos Opcionais (Win10).'
  },
  {
    id: 'app.skype',
    label: 'Skype',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.SkypeApp'],
    deprecatedInModernWin11: true,
    reinstallHint: 'Descontinuado pela Microsoft.',
    presetTags: ['promotional']
  },
  {
    id: 'app.snipping-tool',
    label: 'Ferramenta de Captura',
    category: 'apps-utilities',
    risk: 'moderate',
    appxNames: ['Microsoft.ScreenSketch'],
    msStoreId: '9MZ95KL8MR0L',
    msStoreEvidence: 'https://apps.microsoft.com/detail/snipping-tool/9MZ95KL8MR0L',
    dependenciesNote: 'O atalho Win+Shift+S para captura de tela depende deste aplicativo.',
    reinstallHint: 'Microsoft Store (Snipping Tool).'
  },
  {
    id: 'app.steps-recorder',
    label: 'Gravador de Etapas',
    category: 'optional-features',
    risk: 'safe',
    capabilityPrefixes: ['App.StepsRecorder'],
    deprecatedInModernWin11: true,
    reinstallHint: 'Recursos Opcionais (enquanto disponível no build).'
  },
  {
    id: 'app.sticky-notes',
    label: 'Notas Autoadesivas',
    category: 'apps-utilities',
    risk: 'moderate',
    appxNames: ['Microsoft.MicrosoftStickyNotes'],
    msStoreId: '9NBLGGH4QGHW',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9nblggh4qghw',
    requiresIndividualAction: true,
    dependenciesNote: 'Pode conter anotações locais não sincronizadas.',
    reinstallHint: 'Microsoft Store (Microsoft Sticky Notes).'
  },
  {
    id: 'app.teams',
    label: 'Microsoft Teams',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['MSTeams', 'MicrosoftTeams'],
    reinstallHint: 'Microsoft Store ou instalador oficial da Microsoft.'
  },
  {
    id: 'app.tips',
    label: 'Dicas (Get Started)',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.Getstarted'],
    deprecatedInModernWin11: true,
    reinstallHint: 'Microsoft Store (quando disponível).',
    presetTags: ['promotional']
  },
  {
    id: 'app.todo',
    label: 'Microsoft To Do',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.Todos'],
    msStoreId: '9NBLGGH5R558',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9nblggh5r558',
    reinstallHint: 'Microsoft Store (Microsoft To Do).'
  },
  {
    id: 'app.sound-recorder',
    label: 'Gravador de Voz / Som',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.WindowsSoundRecorder'],
    msStoreId: '9WZDNCRFHWKN',
    msStoreEvidence: 'https://apps.microsoft.com/detail/windows-sound-recorder/9WZDNCRFHWKN',
    reinstallHint: 'Microsoft Store (Sound Recorder).'
  },
  {
    id: 'app.wallet',
    label: 'Carteira (Microsoft Pay)',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.Wallet'],
    deprecatedInModernWin11: true,
    reinstallHint: 'Descontinuado pela Microsoft.',
    presetTags: ['promotional']
  },
  {
    id: 'app.weather',
    label: 'Clima (MSN Weather)',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.BingWeather'],
    msStoreId: '9WZDNCRFJ3Q2',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9wzdncrfj3q2',
    reinstallHint: 'Microsoft Store.',
    presetTags: ['promotional']
  },
  {
    id: 'app.wordpad',
    label: 'WordPad',
    category: 'optional-features',
    risk: 'safe',
    capabilityPrefixes: ['Microsoft.Windows.WordPad'],
    deprecatedInModernWin11: true,
    reinstallHint: 'Removido nativamente a partir do Windows 11 24H2; disponível como Capability apenas até 23H2.'
  },
  {
    id: 'app.phone-link',
    label: 'Vincular ao Celular',
    category: 'apps-utilities',
    risk: 'safe',
    appxNames: ['Microsoft.YourPhone'],
    msStoreId: '9NMPJ99VJBWV',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9nmpj99vjbwv',
    alternativeAction: 'Se marcado como não removível pelo Windows no build atual, desative em Configurações > Bluetooth e dispositivos > Vincular ao Celular.',
    reinstallHint: 'Microsoft Store (Phone Link).'
  },

  // ======================== 2. Jogos e mídia ========================
  {
    id: 'media.game-assist',
    label: 'Microsoft Edge Game Assist',
    category: 'games-media',
    risk: 'safe',
    appxNames: ['Microsoft.Edge.GameAssist'],
    reinstallHint: 'Microsoft Store.'
  },
  {
    id: 'media.solitaire',
    label: 'Microsoft Solitaire Collection',
    category: 'games-media',
    risk: 'safe',
    appxNames: ['Microsoft.MicrosoftSolitaireCollection'],
    msStoreId: '9WZDNCRFHWD2',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9wzdncrfhwd2',
    reinstallHint: 'Microsoft Store.',
    presetTags: ['promotional']
  },
  {
    id: 'media.xbox-apps',
    label: 'Aplicativos Xbox',
    category: 'games-media',
    risk: 'moderate',
    appxNames: [
      'Microsoft.GamingApp',
      'Microsoft.XboxApp',
      'Microsoft.XboxGamingOverlay',
      'Microsoft.Xbox.TCUI',
      'Microsoft.XboxGameOverlay',
      'Microsoft.XboxSpeechToTextOverlay'
    ],
    msStoreIdsByAppx: {
      'microsoft.gamingapp': {
        msStoreId: '9MV0B5HZVK9Z',
        evidence: 'https://apps.microsoft.com/detail/9mv0b5hzvk9z'
      },
      'microsoft.xboxgamingoverlay': {
        msStoreId: '9NZKPSTSNW4P',
        evidence: 'https://apps.microsoft.com/detail/9nzkpstsnw4p'
      }
    },
    dependenciesNote: 'Remover apps Xbox pode afetar recursos de convites, Game Bar e inicialização de títulos do Xbox Game Pass.',
    reinstallHint: 'Microsoft Store (Xbox / Game Bar).'
  },
  {
    id: 'media.xbox-identity',
    label: 'Xbox Identity Provider',
    category: 'games-media',
    risk: 'high',
    appxNames: ['Microsoft.XboxIdentityProvider'],
    msStoreId: '9WZDNCRD1HKW',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9wzdncrd1hkw',
    requiresIndividualAction: true,
    dependenciesNote: 'Dependência de autenticação para jogos da Microsoft Store e Xbox Game Pass. Não recomendado remover se você joga no PC.',
    alternativeAction: 'Mantenha instalado para evitar falhas de login em jogos da Store/Game Pass.',
    reinstallHint: 'Microsoft Store (Xbox Identity Provider).'
  },
  {
    id: 'media.movies-tv',
    label: 'Filmes e TV',
    category: 'games-media',
    risk: 'safe',
    appxNames: ['Microsoft.ZuneVideo'],
    msStoreId: '9WZDNCRFJ3P2',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9wzdncrfj3p2',
    reinstallHint: 'Microsoft Store (Movies & TV).'
  },
  {
    id: 'media.wmp-modern',
    label: 'Reprodutor Multimídia (moderno)',
    category: 'games-media',
    risk: 'safe',
    appxNames: ['Microsoft.ZuneMusic'],
    msStoreId: '9WZDNCRFJ3PT',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9wzdncrfj3pt',
    reinstallHint: 'Microsoft Store (Media Player).'
  },
  {
    id: 'media.wmp-legacy',
    label: 'Windows Media Player (clássico)',
    category: 'games-media',
    risk: 'moderate',
    capabilityPrefixes: ['Media.WindowsMediaPlayer'],
    optionalFeatureNames: ['WindowsMediaPlayer'],
    dependenciesNote: 'Alguns aplicativos e jogos antigos dependem das bibliotecas do WMP clássico.',
    reinstallHint: 'Recursos Opcionais do Windows.'
  },
  {
    id: 'media.playback-feature',
    label: 'Recursos de Mídia (MediaPlayback)',
    category: 'games-media',
    risk: 'high',
    optionalFeatureNames: ['MediaPlayback'],
    requiresIndividualAction: true,
    dependenciesNote: 'Desabilitar MediaPlayback impacta reprodução de áudio/vídeo e codecs DirectShow em diversos aplicativos.',
    alternativeAction: 'Mantido somente para inventário; evite desativar em sistemas de uso geral.',
    reinstallHint: 'Ativar Recursos do Windows > Recursos de Mídia.'
  },
  {
    id: 'media.mixed-reality',
    label: 'Portal de Realidade Misturada',
    category: 'games-media',
    risk: 'safe',
    appxNames: ['Microsoft.MixedReality.Portal'],
    deprecatedInModernWin11: true,
    reinstallHint: 'Descontinuado a partir do Windows 11 24H2.'
  },

  // ======================== 3. Produtividade e sincronização ========================
  {
    id: 'prod.office-hub',
    label: 'Microsoft 365 (Hub / Atalho)',
    category: 'productivity-sync',
    risk: 'safe',
    appxNames: ['Microsoft.MicrosoftOfficeHub'],
    msStoreId: '9WZDNCRD29V9',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9wzdncrd29v9',
    requiresIndividualAction: true,
    dependenciesNote: 'Apenas o aplicativo de atalho/hub da Store; não remove a suíte Microsoft 365/Office Win32.',
    reinstallHint: 'Microsoft Store (Microsoft 365 Copilot / Hub).'
  },
  {
    id: 'prod.office-suite',
    label: 'Microsoft 365 / Office (Suíte Win32)',
    category: 'productivity-sync',
    risk: 'high',
    win32Patterns: [/^Microsoft\s+(365|Office)/i],
    requiresIndividualAction: true,
    dependenciesNote: 'Contém licença, documentos recentes e perfis do Outlook. Mantido fora de lotes automáticos de Debloat.',
    alternativeAction: 'Para desinstalar a suíte completa, use Configurações > Aplicativos > Aplicativos instalados.',
    reinstallHint: 'Instalador oficial em account.microsoft.com.'
  },
  {
    id: 'prod.onedrive',
    label: 'Microsoft OneDrive',
    category: 'productivity-sync',
    risk: 'high',
    win32Patterns: [/^Microsoft\s+OneDrive$/i, /^OneDriveSetup$/i],
    requiresIndividualAction: true,
    dependenciesNote: 'Pode sincronizar Área de Trabalho, Documentos e Imagens (Known Folder Move). Desvincule a conta antes de qualquer remoção para preservar arquivos.',
    alternativeAction: 'Desative a inicialização automática na aba Inicialização ou desvincule a conta nas configurações do OneDrive.',
    reinstallHint: 'Instalador oficial da Microsoft (onedrive.live.com).'
  },
  {
    id: 'prod.onesync',
    label: 'OneSync (Sincronização de Contas)',
    category: 'productivity-sync',
    risk: 'protected',
    appxNames: ['OneCoreUAP.OneSync'],
    protected: true,
    protectedReason: 'Componente de sincronização de contas, contatos e calendário do Windows; preservado para evitar falhas de perfil.'
  },

  // ======================== 4. Recursos opcionais, acessibilidade e ferramentas ========================
  {
    id: 'feat.hello-face',
    label: 'Windows Hello (Reconhecimento Facial)',
    category: 'accessibility-tools',
    risk: 'high',
    capabilityPrefixes: ['Hello.Face'],
    requiresIndividualAction: true,
    dependenciesNote: 'Recurso de autenticação biométrica. Preservado para não bloquear login Windows Hello em uso.',
    alternativeAction: 'Gerencie métodos de entrada em Configurações > Contas > Opções de entrada.',
    reinstallHint: 'Recursos Opcionais do Windows.'
  },
  {
    id: 'feat.handwriting',
    label: 'Manuscrito / Escrita à Tinta',
    category: 'accessibility-tools',
    risk: 'moderate',
    capabilityPrefixes: ['Language.Handwriting'],
    requiresIndividualAction: true,
    dependenciesNote: 'Recurso de acessibilidade e entrada por caneta/toque.',
    reinstallHint: 'Configurações > Hora e idioma > Idioma e região.'
  },
  {
    id: 'feat.math-recognizer',
    label: 'Painel de Entrada Matemática',
    category: 'optional-features',
    risk: 'safe',
    capabilityPrefixes: ['MathRecognizer'],
    reinstallHint: 'Recursos Opcionais do Windows.'
  },
  {
    id: 'feat.speech',
    label: 'Reconhecimento de Fala / Texto para Fala',
    category: 'accessibility-tools',
    risk: 'high',
    capabilityPrefixes: ['Language.Speech', 'Language.TextToSpeech'],
    requiresIndividualAction: true,
    dependenciesNote: 'Essencial para acessibilidade (Narrador e leitura em voz alta).',
    alternativeAction: 'Mantenha instalado se utilizar recursos de acessibilidade ou síntese de voz.',
    reinstallHint: 'Configurações > Hora e idioma > Fala.'
  },
  {
    id: 'feat.ie-mode',
    label: 'Internet Explorer (Modo IE / Legado)',
    category: 'optional-features',
    risk: 'moderate',
    capabilityPrefixes: ['Browser.InternetExplorer'],
    optionalFeatureNames: ['Internet-Explorer-Optional-amd64'],
    dependenciesNote: 'Necessário para o Modo Internet Explorer no Edge e softwares legados baseados em MSHTML.',
    reinstallHint: 'Recursos Opcionais do Windows.'
  },
  {
    id: 'feat.openssh-client',
    label: 'Cliente OpenSSH',
    category: 'optional-features',
    risk: 'moderate',
    capabilityPrefixes: ['OpenSSH.Client'],
    dependenciesNote: 'Usado por Git via SSH e conexões remotas em terminal.',
    reinstallHint: 'Recursos Opcionais do Windows (OpenSSH Client).'
  },
  {
    id: 'feat.powershell-v2',
    label: 'Windows PowerShell 2.0 (Legado)',
    category: 'optional-features',
    risk: 'safe',
    optionalFeatureNames: ['MicrosoftWindowsPowerShellV2Root', 'MicrosoftWindowsPowerShellV2'],
    deprecatedInModernWin11: true,
    reinstallHint: 'Ativar ou desativar recursos do Windows (quando presente no build).'
  },
  {
    id: 'feat.powershell-ise',
    label: 'Windows PowerShell ISE',
    category: 'optional-features',
    risk: 'safe',
    capabilityPrefixes: ['Microsoft.Windows.PowerShell.ISE'],
    reinstallHint: 'Recursos Opcionais do Windows.'
  },
  {
    id: 'feat.recall',
    label: 'Windows Recall',
    category: 'optional-features',
    risk: 'moderate',
    optionalFeatureNames: ['Recall'],
    dependenciesNote: 'Disponível apenas em PCs Copilot+ (Windows 11 24H2+ com NPU).',
    reinstallHint: 'Ativar ou desativar recursos do Windows (requer reinicialização).'
  },
  {
    id: 'feat.remote-desktop-app',
    label: 'Área de Trabalho Remota (App Store)',
    category: 'optional-features',
    risk: 'safe',
    appxNames: ['Microsoft.RemoteDesktop'],
    msStoreId: '9WZDNCRFJ3PS',
    msStoreEvidence: 'https://apps.microsoft.com/detail/9wzdncrfj3ps',
    dependenciesNote: 'Apenas o aplicativo da Store; preserva o cliente nativo mstsc.exe do Windows.',
    reinstallHint: 'Microsoft Store.'
  },
  {
    id: 'feat.windows-terminal',
    label: 'Windows Terminal',
    category: 'system-protected',
    risk: 'protected',
    appxNames: ['Microsoft.WindowsTerminal'],
    protected: true,
    protectedReason: 'Console padrão do Windows 11 e ferramenta essencial de diagnóstico/manutenção.'
  },

  // ======================== 5. Microsoft Store e dependências protegidas ========================
  {
    id: 'sys.microsoft-store',
    label: 'Microsoft Store',
    category: 'system-protected',
    risk: 'protected',
    appxNames: ['Microsoft.WindowsStore', 'Microsoft.StorePurchaseApp'],
    appxPrefixes: ['Microsoft.Services.Store'],
    protected: true,
    protectedReason: 'Essencial para instalar, atualizar e reinstalar aplicativos da Microsoft Store.'
  },
  {
    id: 'sys.app-installer',
    label: 'Instalador de Aplicativo (WinGet)',
    category: 'system-protected',
    risk: 'protected',
    appxNames: ['Microsoft.DesktopAppInstaller'],
    appxPrefixes: ['Microsoft.Winget.Source'],
    protected: true,
    protectedReason: 'Dependência direta do WinGet usado pelo CoreShift em Instalar essenciais e Atualizar aplicativos.'
  },
  {
    id: 'sys.runtimes',
    label: 'Runtimes compartilhados do Windows',
    category: 'system-protected',
    risk: 'protected',
    appxPrefixes: [
      'Microsoft.VCLibs',
      'Microsoft.UI.Xaml',
      'Microsoft.NET.',
      'Microsoft.WindowsAppRuntime',
      'Microsoft.DirectX'
    ],
    protected: true,
    protectedReason: 'Bibliotecas compartilhadas (VCLibs, UI.Xaml, .NET, WindowsAppRuntime) exigidas por aplicativos modernos e pelo próprio shell.'
  },
  {
    id: 'sys.shell-security',
    label: 'Segurança, Shell e Busca do Windows',
    category: 'system-protected',
    risk: 'protected',
    appxNames: [
      'Microsoft.SecHealthUI',
      'Microsoft.Windows.SecHealthUI',
      'Microsoft.Windows.ShellExperienceHost',
      'Microsoft.Windows.StartMenuExperienceHost',
      'Microsoft.AAD.BrokerPlugin',
      'Microsoft.AccountsControl'
    ],
    appxPrefixes: [
      'Microsoft.Windows.Search',
      'MicrosoftWindows.Client.',
      'Windows.CBSPreview'
    ],
    protected: true,
    protectedReason: 'Componente essencial de segurança, autenticação, busca ou shell do Windows.'
  }
];

export function matchDebloatCatalogByAppx(packageName: string): DebloatCatalogEntry | null {
  const lower = packageName.trim().toLowerCase();
  if (!lower) return null;
  for (const entry of DEBLOAT_CATALOG) {
    if (entry.appxNames?.some((n) => n.toLowerCase() === lower)) {
      return entry;
    }
    if (entry.appxPrefixes?.some((p) => lower.startsWith(p.toLowerCase()))) {
      return entry;
    }
  }
  return null;
}

export function matchDebloatCatalogByWin32(displayName: string, keyName: string): DebloatCatalogEntry | null {
  for (const entry of DEBLOAT_CATALOG) {
    if (!entry.win32Patterns) continue;
    if (entry.win32Patterns.some((rx) => rx.test(displayName) || rx.test(keyName))) {
      return entry;
    }
  }
  return null;
}

export function matchDebloatCatalogByOptionalFeature(featureName: string): DebloatCatalogEntry | null {
  const lower = featureName.trim().toLowerCase();
  for (const entry of DEBLOAT_CATALOG) {
    if (entry.optionalFeatureNames?.some((f) => f.toLowerCase() === lower)) {
      return entry;
    }
  }
  return null;
}

export function matchDebloatCatalogByCapability(capabilityName: string): DebloatCatalogEntry | null {
  const lower = capabilityName.trim().toLowerCase();
  for (const entry of DEBLOAT_CATALOG) {
    if (entry.capabilityPrefixes?.some((p) => lower.startsWith(p.toLowerCase()))) {
      return entry;
    }
  }
  return null;
}

export function resolveCatalogMsStoreEntry(
  entry: DebloatCatalogEntry | null,
  packageName?: string | null
): { msStoreId: string; evidence: string } | null {
  if (!entry || entry.deprecatedInModernWin11) return null;
  const key = packageName?.trim().toLowerCase();
  if (key && entry.msStoreIdsByAppx?.[key]) {
    const found = entry.msStoreIdsByAppx[key];
    if (found?.msStoreId && found.evidence) {
      return { msStoreId: found.msStoreId, evidence: found.evidence };
    }
  }
  if (entry.msStoreId && entry.msStoreEvidence) {
    return { msStoreId: entry.msStoreId, evidence: entry.msStoreEvidence };
  }
  return null;
}
