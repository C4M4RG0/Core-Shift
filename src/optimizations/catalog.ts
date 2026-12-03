import type { OptimizationDefinition } from '@shared/types/optimization';

/**
 * Catálogo inicial de otimizações (v0.1.0).
 *
 * Princípios:
 *  - Apenas chaves oficiais e documentadas do Windows.
 *  - Classificação conservadora: popularidade na internet não torna um ajuste "seguro".
 *  - Sem promessas infundadas de ganho de FPS ou redução mágica de latência.
 *  - Na versão 0.1.0 o motor opera exclusivamente em detecção e simulação;
 *    aplicação real entra na v0.2.0 junto com Backup e Restauração.
 */
export const OPTIMIZATION_CATALOG: readonly OptimizationDefinition[] = [
  {
    id: 'windows.visual.transparency',
    name: 'Desativar efeitos de transparência',
    description: 'Desliga o efeito Mica/Acrylic em janelas, barra de tarefas e menus do Windows.',
    category: 'visual',
    purpose: 'Reduzir o custo de composição gráfica da interface em GPUs integradas ou sistemas com recursos limitados.',
    benefits: [
      'Menor carga de composição no Desktop Window Manager (DWM).',
      'Pode melhorar a responsividade da interface em GPUs integradas mais antigas.'
    ],
    sideEffects: ['Superfícies translúcidas passam a usar cores sólidas.'],
    evidence: [
      {
        title: 'Personalização de cores e transparência no Windows',
        url: 'https://support.microsoft.com/windows',
        note: 'Equivalente à opção Configurações > Personalização > Cores > Efeitos de transparência.'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Reversível restaurando EnableTransparency para 1 ou pela tela de Configurações do Windows.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
        name: 'EnableTransparency',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.visual.window-animations',
    name: 'Desativar animações ao minimizar e maximizar janelas',
    description: 'Remove a animação de transição ao minimizar e maximizar janelas no desktop.',
    category: 'visual',
    purpose: 'Tornar a alternância entre janelas imediata, sem atraso visual.',
    benefits: ['Transição instantânea ao alternar ou minimizar janelas.'],
    sideEffects: ['Transições visuais ficam abruptas (preferência estética).'],
    evidence: [
      {
        title: 'Opções de Desempenho do Windows (SystemPropertiesPerformance)',
        url: 'https://learn.microsoft.com/windows/win32/api/winuser/ns-winuser-animationinfo',
        note: 'Equivalente à caixa "Animar janelas ao minimizar e maximizar".'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'logoff',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo MinAnimate como "1".',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Control Panel\\Desktop\\WindowMetrics',
        name: 'MinAnimate',
        valueType: 'REG_SZ',
        target: '0',
        windowsDefault: '1'
      }
    ]
  },
  {
    id: 'windows.suggestions.start-menu',
    name: 'Desativar sugestões no Menu Iniciar',
    description: 'Impede a exibição de recomendações promocionais de aplicativos no Menu Iniciar.',
    category: 'suggestions',
    purpose: 'Manter o Menu Iniciar limpo e evitar tráfego em segundo plano para sugestões promocionais.',
    benefits: ['Reduz distrações visuais e conteúdo promocional no Menu Iniciar.'],
    sideEffects: ['Nenhum impacto em aplicativos instalados ou pesquisa local.'],
    evidence: [
      {
        title: 'ContentDeliveryManager — gerenciamento de recomendações do Windows',
        url: 'https://learn.microsoft.com/windows/configuration/windows-spotlight/',
        note: 'Equivalente às opções de recomendações em Configurações > Personalização > Iniciar.'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager',
        name: 'SubscribedContent-338388Enabled',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      },
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager',
        name: 'SystemPaneSuggestionsEnabled',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.suggestions.tips',
    name: 'Desativar dicas e notificações promocionais',
    description: 'Desliga dicas do Windows e sugestões periódicas de recursos na central de notificações.',
    category: 'suggestions',
    purpose: 'Reduzir interrupções durante uso profissional ou jogos.',
    benefits: ['Menos notificações não solicitadas do sistema operacional.'],
    sideEffects: ['O usuário deixa de receber avisos sobre novos recursos do Windows.'],
    evidence: [
      {
        title: 'Configurações de Notificações e Dicas do Windows',
        url: 'https://support.microsoft.com/windows',
        note: 'Equivalente a Configurações > Sistema > Notificações > Configurações adicionais.'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager',
        name: 'SubscribedContent-338389Enabled',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      },
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager',
        name: 'SoftLandingEnabled',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.suggestions.settings-app',
    name: 'Desativar conteúdo sugerido nas Configurações',
    description: 'Oculta cartões de sugestão dentro do aplicativo Configurações do Windows.',
    category: 'suggestions',
    purpose: 'Reduzir ruído visual e chamadas de conteúdo dinâmico no app Configurações.',
    benefits: ['Interface de Configurações mais direta e limpa.'],
    sideEffects: ['Nenhum impacto funcional.'],
    evidence: [
      {
        title: 'Configurações > Privacidade e segurança > Geral',
        url: 'https://support.microsoft.com/windows'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager',
        name: 'SubscribedContent-338393Enabled',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      },
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager',
        name: 'SubscribedContent-353694Enabled',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.privacy.advertising-id',
    name: 'Desativar ID de publicidade do Windows',
    description: 'Impede que aplicativos utilizem o identificador de publicidade do Windows para anúncios personalizados.',
    category: 'privacy',
    purpose: 'Aumentar a privacidade do perfil local sem afetar a funcionalidade do sistema.',
    benefits: ['Aplicativos não recebem o identificador de publicidade do sistema.'],
    sideEffects: ['Anúncios em apps da Microsoft Store deixam de ser personalizados.'],
    evidence: [
      {
        title: 'Configurações gerais de privacidade no Windows',
        url: 'https://support.microsoft.com/windows',
        note: 'Equivalente a Configurações > Privacidade e segurança > Geral > Permitir que os aplicativos mostrem anúncios personalizados.'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo',
        name: 'Enabled',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.privacy.tailored-experiences',
    name: 'Desativar experiências personalizadas',
    description: 'Desativa recomendações e dicas geradas com base nos dados de diagnóstico do dispositivo.',
    category: 'privacy',
    purpose: 'Reduzir uso de telemetria para personalização comercial no sistema.',
    benefits: ['Maior controle sobre o uso dos dados de diagnóstico.'],
    sideEffects: ['Nenhum impacto em atualizações ou estabilidade.'],
    evidence: [
      {
        title: 'Diagnóstico e comentários do Windows',
        url: 'https://learn.microsoft.com/windows/privacy/configure-windows-diagnostic-data-in-your-organization'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Privacy',
        name: 'TailoredExperiencesWithDiagnosticDataEnabled',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.privacy.activity-history',
    name: 'Desativar publicação do Histórico de Atividades',
    description: 'Aplica política do sistema para impedir a publicação do histórico de atividades do usuário.',
    category: 'privacy',
    purpose: 'Impedir registro contínuo de histórico de atividades entre dispositivos.',
    benefits: ['Reduz coleta local e sincronização de histórico de atividades.'],
    sideEffects: ['Recurso de histórico de atividades sincronizado fica desativado.'],
    evidence: [
      {
        title: 'Políticas de Histórico de Atividades — Microsoft Learn',
        url: 'https://learn.microsoft.com/windows/client-management/mdm/policy-csp-privacy'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'moderate',
    requiresAdmin: true,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    changes: [
      {
        kind: 'registry',
        hive: 'HKLM',
        key: 'SOFTWARE\\Policies\\Microsoft\\Windows\\System',
        name: 'PublishUserActivities',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: null
      }
    ]
  },
  {
    id: 'windows.search.disable-web-suggestions',
    name: 'Desativar resultados da Web (Bing) na busca do Menu Iniciar',
    description: 'Restringe a caixa de pesquisa do Menu Iniciar a arquivos, aplicativos e configurações locais.',
    category: 'search',
    purpose: 'Evitar consultas HTTP em tempo real a cada tecla digitada no Menu Iniciar.',
    benefits: [
      'Pesquisa local mais previsível e sem resultados web misturados.',
      'Evita envio de termos digitados na busca local para o Bing.'
    ],
    sideEffects: [
      'Deixa de exibir sugestões da web diretamente no Menu Iniciar.',
      'Requer reiniciar o Windows Explorer para refletir imediatamente.'
    ],
    evidence: [
      {
        title: 'Política DisableSearchBoxSuggestions — Microsoft Learn',
        url: 'https://learn.microsoft.com/windows/client-management/mdm/policy-csp-search'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'moderate',
    requiresAdmin: false,
    restart: 'explorer',
    dependencies: [],
    conflicts: [],
    reversible: true,
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'SOFTWARE\\Policies\\Microsoft\\Windows\\Explorer',
        name: 'DisableSearchBoxSuggestions',
        valueType: 'REG_DWORD',
        target: 1,
        windowsDefault: null
      }
    ]
  },
  {
    id: 'windows.gaming.game-mode',
    name: 'Ativar Modo de Jogo do Windows',
    description: 'Garante que o Modo de Jogo nativo do Windows esteja habilitado.',
    category: 'gaming',
    purpose: 'Permitir que o Windows priorize recursos do sistema para jogos em execução e adie notificações do Windows Update durante a partida.',
    benefits: [
      'Mecanismo oficial da Microsoft para reduzir interferências em segundo plano durante jogos.'
    ],
    sideEffects: ['Nenhum efeito colateral relevante conhecido.'],
    evidence: [
      {
        title: 'Usar o Modo de Jogo ao jogar no computador — Suporte Microsoft',
        url: 'https://support.xbox.com/help/games-apps/game-setup-and-play/use-game-mode-gaming-on-pc'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'SOFTWARE\\Microsoft\\GameBar',
        name: 'AutoGameModeEnabled',
        valueType: 'REG_DWORD',
        target: 1,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.gaming.disable-game-dvr',
    name: 'Desativar gravação em segundo plano (Game DVR)',
    description: 'Desabilita a gravação contínua em segundo plano do Xbox Game DVR.',
    category: 'gaming',
    purpose: 'Evitar uso constante de codificador de vídeo da GPU e escrita em disco para clipes automáticos quando o recurso não é utilizado.',
    benefits: [
      'Libera o codificador de vídeo da GPU quando a gravação automática não é desejada.'
    ],
    sideEffects: ['Desativa o recurso "Gravar o que aconteceu" da Game Bar.'],
    evidence: [
      {
        title: 'Configurações de captura da Xbox Game Bar',
        url: 'https://support.xbox.com/help/friends-social-activity/share-socialize/record-game-clips-game-bar-windows-10'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'System\\GameConfigStore',
        name: 'GameDVR_Enabled',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.gaming.hags-check',
    name: 'Diagnóstico de HAGS (Agendamento de GPU Acelerado por Hardware)',
    description: 'Verifica se o Hardware-Accelerated GPU Scheduling (HwSchMode = 2) está ativo no Windows.',
    category: 'gaming',
    purpose: 'Informar o estado atual do HAGS sem alterá-lo automaticamente, pois o impacto varia conforme driver, GPU e jogo.',
    benefits: ['Permite verificar rapidamente se o recurso está habilitado (necessário para tecnologias como Frame Generation).'],
    sideEffects: ['Item somente leitura (diagnóstico). Alterações devem ser feitas em Configurações > Sistema > Tela > Elementos gráficos.'],
    evidence: [
      {
        title: 'Hardware Accelerated GPU Scheduling — Microsoft DirectX DevBlog',
        url: 'https://devblogs.microsoft.com/directx/hardware-accelerated-gpu-scheduling/'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041, gpuVendors: ['NVIDIA', 'AMD', 'Intel'] },
    hardwareNotes: 'Requer driver WDDM 2.7+ compatível.',
    risk: 'safe',
    requiresAdmin: false,
    restart: 'reboot',
    dependencies: [],
    conflicts: [],
    reversible: true,
    detectOnly: true,
    changes: [
      {
        kind: 'registry',
        hive: 'HKLM',
        key: 'SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers',
        name: 'HwSchMode',
        valueType: 'REG_DWORD',
        target: 2,
        windowsDefault: 2
      }
    ]
  }
];
