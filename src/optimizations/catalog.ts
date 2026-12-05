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
  },

  // ==========================================================================
  // Etapa 3A — Preferências reversíveis do Explorador e Barra de Tarefas
  // ==========================================================================
  {
    id: 'windows.explorer.show-hidden-files',
    name: 'Mostrar arquivos e pastas ocultos no Explorador',
    description: 'Exibe arquivos e pastas com atributo oculto no Explorador de Arquivos.',
    category: 'system',
    purpose: 'Facilitar acesso a pastas de configuração e diagnóstico como AppData sem precisar ativar manualmente.',
    benefits: ['Visibilidade direta de pastas ocultas de aplicativos e configurações.'],
    sideEffects: ['Pastas como AppData e arquivos ocultos ficam visíveis no Explorador.'],
    evidence: [
      {
        title: 'Opções de Pasta do Explorador de Arquivos — Microsoft Support',
        url: 'https://support.microsoft.com/windows',
        note: 'Equivalente a Explorador > Opções > Modo de Exibição > Mostrar arquivos, pastas e unidades ocultas.'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'explorer',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo Hidden como 2.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced',
        name: 'Hidden',
        valueType: 'REG_DWORD',
        target: 1,
        windowsDefault: 2
      }
    ]
  },
  {
    id: 'windows.explorer.show-file-extensions',
    name: 'Mostrar extensões de arquivos conhecidos',
    description: 'Exibe extensões como .exe, .pdf e .zip em todos os arquivos no Explorador.',
    category: 'system',
    purpose: 'Aumentar clareza e segurança ao identificar o tipo real de arquivos baixados.',
    benefits: ['Evita confusão com arquivos de extensão dupla (ex.: documento.pdf.exe).'],
    sideEffects: ['Ao renomear arquivos, a extensão também aparece selecionável.'],
    evidence: [
      {
        title: 'Extensões de nome de arquivo — Explorador do Windows',
        url: 'https://support.microsoft.com/windows',
        note: 'Equivalente a desmarcar "Ocultar as extensões dos tipos de arquivo conhecidos".'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'explorer',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo HideFileExt como 1.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced',
        name: 'HideFileExt',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.explorer.show-super-hidden',
    name: 'Mostrar arquivos protegidos do sistema operacional',
    description: 'Exibe arquivos de sistema protegidos (como desktop.ini) no Explorador de Arquivos.',
    category: 'system',
    purpose: 'Uso avançado para inspecionar arquivos de configuração de sistema ocultos.',
    benefits: ['Visibilidade completa para diagnóstico técnico.'],
    sideEffects: ['Exibe arquivos como desktop.ini na área de trabalho e pastas; evite excluí-los.'],
    evidence: [
      {
        title: 'ShowSuperHidden — Explorer Advanced',
        url: 'https://support.microsoft.com/windows'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'moderate',
    requiresAdmin: false,
    restart: 'explorer',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo ShowSuperHidden como 0.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced',
        name: 'ShowSuperHidden',
        valueType: 'REG_DWORD',
        target: 1,
        windowsDefault: 0
      }
    ]
  },
  {
    id: 'windows.explorer.open-this-pc',
    name: 'Abrir o Explorador de Arquivos em "Este Computador"',
    description: 'Configura o Explorador para abrir diretamente em Este Computador em vez de Início/Acesso Rápido.',
    category: 'system',
    purpose: 'Acesso imediato aos discos locais e unidades conectadas ao abrir o Explorador.',
    benefits: ['Reduz cliques para acessar discos C:, D: e unidades removíveis.'],
    sideEffects: ['A tela Início/Acesso Rápido continua acessível pelo painel lateral.'],
    evidence: [
      {
        title: 'LaunchTo — Explorador de Arquivos',
        url: 'https://support.microsoft.com/windows',
        note: '1 = Este Computador; 2 = Acesso Rápido/Início.'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo LaunchTo como 2.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced',
        name: 'LaunchTo',
        valueType: 'REG_DWORD',
        target: 1,
        windowsDefault: 2
      }
    ]
  },
  {
    id: 'windows.explorer.disable-info-tips',
    name: 'Ocultar descrições pop-up de itens de pasta',
    description: 'Desativa os balões pop-up de informação ao passar o mouse sobre pastas e arquivos.',
    category: 'visual',
    purpose: 'Reduzir poluição visual ao navegar por pastas com muitos arquivos.',
    benefits: ['Navegação mais limpa no Explorador e na Área de Trabalho.'],
    sideEffects: ['Deixa de exibir resumo de tamanho/data ao pairar sobre pastas.'],
    evidence: [
      {
        title: 'ShowInfoTip — Opções de Pasta',
        url: 'https://support.microsoft.com/windows'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'explorer',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo ShowInfoTip como 1.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced',
        name: 'ShowInfoTip',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.explorer.classic-context-menu',
    name: 'Restaurar menu de contexto clássico no Windows 11',
    description: 'Exibe diretamente o menu completo do botão direito no Windows 11 sem precisar clicar em "Mostrar mais opções".',
    category: 'system',
    purpose: 'Acesso direto a todas as opções de contexto (7-Zip, Git, propriedades estendidas) em um clique.',
    benefits: ['Elimina o clique extra em "Mostrar mais opções" no Explorador do Windows 11.'],
    sideEffects: ['Requer reiniciar o Windows Explorer para entrar em vigor imediatamente.'],
    evidence: [
      {
        title: 'CLSID {86ca1aa0-34aa-4e8b-a509-50c905bae2a2} — Menu de contexto clássico Win11',
        note: 'Aplicável somente ao Windows 11 (build 22000+). Reversível removendo a subchave InprocServer32.'
      }
    ],
    compatibility: { os: ['win11'], minBuild: 22000 },
    risk: 'moderate',
    requiresAdmin: false,
    restart: 'explorer',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Reversível removendo a subchave HKCU\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32',
        name: '',
        valueType: 'REG_SZ',
        target: '',
        windowsDefault: null,
        deleteKeyOnRevert: true
      }
    ]
  },
  {
    id: 'windows.taskbar.end-task',
    name: 'Habilitar "Finalizar tarefa" na barra de tarefas (Win11)',
    description: 'Adiciona a opção oficial "Finalizar tarefa" ao clicar com o botão direito em um app na barra de tarefas.',
    category: 'system',
    purpose: 'Atalho oficial para encerrar aplicativos travados sem precisar abrir o Gerenciador de Tarefas.',
    benefits: ['Recurso nativo das Configurações para Desenvolvedores do Windows 11 23H2+.'],
    sideEffects: ['Apenas habilita a opção no menu da barra de tarefas; não encerra nenhum processo automaticamente.'],
    evidence: [
      {
        title: 'Configurações > Sistema > Para desenvolvedores > Finalizar tarefa',
        url: 'https://learn.microsoft.com/windows/apps/get-started/developer-mode-features-and-debugging'
      }
    ],
    compatibility: { os: ['win11'], minBuild: 22621 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo TaskbarEndTask como 0 ou removendo o valor.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced\\TaskbarDeveloperSettings',
        name: 'TaskbarEndTask',
        valueType: 'REG_DWORD',
        target: 1,
        windowsDefault: 0
      }
    ]
  },
  {
    id: 'windows.taskbar.align-left',
    name: 'Alinhar barra de tarefas à esquerda (Win11)',
    description: 'Move o botão Iniciar e os ícones da barra de tarefas para a esquerda, como no Windows 10.',
    category: 'visual',
    purpose: 'Manter a posição fixa do botão Iniciar no canto inferior esquerdo.',
    benefits: ['Posição constante do Menu Iniciar independentemente de quantos apps estão abertos.'],
    sideEffects: ['Preferência puramente visual.'],
    evidence: [
      {
        title: 'Configurações > Personalização > Barra de tarefas > Alinhamento',
        url: 'https://support.microsoft.com/windows'
      }
    ],
    compatibility: { os: ['win11'], minBuild: 22000 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo TaskbarAl como 1 (centralizado).',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced',
        name: 'TaskbarAl',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.taskbar.hide-widgets',
    name: 'Ocultar botão Widgets da barra de tarefas (Win11)',
    description: 'Oculta o botão de Widgets (notícias/clima) na barra de tarefas do Windows 11.',
    category: 'visual',
    purpose: 'Liberar espaço na barra de tarefas e reduzir distrações visuais.',
    benefits: ['Barra de tarefas mais limpa sem alterar políticas globais do sistema.'],
    sideEffects: ['O painel Widgets continua acessível pelo atalho Win+W se necessário.'],
    evidence: [
      {
        title: 'Configurações > Personalização > Barra de tarefas > Widgets',
        url: 'https://support.microsoft.com/windows'
      }
    ],
    compatibility: { os: ['win11'], minBuild: 22000 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo TaskbarDa como 1.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced',
        name: 'TaskbarDa',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.taskbar.hide-task-view',
    name: 'Ocultar botão Visão de Tarefas da barra de tarefas',
    description: 'Remove o ícone de Visão de Tarefas da barra de tarefas (o atalho Win+Tab continua funcionando).',
    category: 'visual',
    purpose: 'Deixar a barra de tarefas mais enxuta para quem usa Alt+Tab ou Win+Tab.',
    benefits: ['Mais espaço útil para aplicativos fixados na barra de tarefas.'],
    sideEffects: ['Nenhum; Win+Tab continua abrindo a Visão de Tarefas.'],
    evidence: [
      {
        title: 'Configurações > Personalização > Barra de tarefas > Visão de tarefas',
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
    reversibilityNote: 'Restaurável definindo ShowTaskViewButton como 1.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced',
        name: 'ShowTaskViewButton',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.taskbar.search-icon-only',
    name: 'Exibir busca da barra de tarefas apenas como ícone',
    description: 'Substitui a caixa larga de pesquisa na barra de tarefas por um ícone compacto.',
    category: 'search',
    purpose: 'Economizar espaço horizontal na barra de tarefas mantendo o botão de pesquisa acessível.',
    benefits: ['Mais espaço livre na barra de tarefas.'],
    sideEffects: ['Nenhum; clicar no ícone ou pressionar Win abre a busca normalmente.'],
    evidence: [
      {
        title: 'SearchboxTaskbarMode — Barra de tarefas do Windows',
        url: 'https://support.microsoft.com/windows',
        note: '0 = Oculto, 1 = Ícone de pesquisa, 2 = Caixa de pesquisa.'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo SearchboxTaskbarMode como 2.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Search',
        name: 'SearchboxTaskbarMode',
        valueType: 'REG_DWORD',
        target: 1,
        windowsDefault: 2
      }
    ]
  },
  {
    id: 'windows.taskbar.always-show-tray-icons',
    name: 'Sempre mostrar todos os ícones na bandeja do sistema (Win10)',
    description: 'Desativa o recolhimento automático de ícones na área de notificação do Windows 10.',
    category: 'visual',
    purpose: 'Exibir todos os aplicativos em execução na bandeja sem precisar abrir a seta oculta.',
    benefits: ['Visibilidade imediata de ícones de áudio, rede, periféricos e utilitários.'],
    sideEffects: ['Aplica-se apenas ao Windows 10 (no Windows 11 22H2+ a bandeja é gerenciada por aplicativo).'],
    evidence: [
      {
        title: 'EnableAutoTray — Área de notificação do Windows 10',
        url: 'https://support.microsoft.com/windows'
      }
    ],
    compatibility: { os: ['win10'], minBuild: 19041, maxBuild: 19045 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'explorer',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo EnableAutoTray como 1.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer',
        name: 'EnableAutoTray',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.desktop.show-this-pc-icon',
    name: 'Exibir ícone "Este Computador" na Área de Trabalho',
    description: 'Adiciona o ícone oficial de sistema "Este Computador" na área de trabalho.',
    category: 'visual',
    purpose: 'Acesso rápido às unidades de disco e propriedades do sistema diretamente da área de trabalho.',
    benefits: ['Atalho oficial do Windows sem criar arquivos .lnk manuais.'],
    sideEffects: ['Preferência puramente visual.'],
    evidence: [
      {
        title: 'Configurações de ícones da área de trabalho — Microsoft Support',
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
    reversibilityNote: 'Restaurável definindo o valor como 1 (oculto).',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\HideDesktopIcons\\NewStartPanel',
        name: '{20D04FE0-3AEA-1069-A2D8-08002B30309D}',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.input.disable-mouse-acceleration',
    name: 'Desativar aceleração do mouse ("Aprimorar precisão do ponteiro")',
    description: 'Desliga a curva de aceleração do ponteiro do Windows para movimento linear 1:1.',
    category: 'gaming',
    purpose: 'Garantir resposta previsível e linear do mouse em jogos competitivos e edição precisa.',
    benefits: ['Movimento consistente do ponteiro independente da velocidade da mão.'],
    sideEffects: ['Pode exigir encerrar sessão/reiniciar para refletir em todos os aplicativos; preferência de uso.'],
    evidence: [
      {
        title: 'Propriedades do Mouse > Opções do Ponteiro > Aprimorar precisão do ponteiro',
        url: 'https://support.microsoft.com/windows'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'logoff',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo MouseSpeed=1, MouseThreshold1=6 e MouseThreshold2=10.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Control Panel\\Mouse',
        name: 'MouseSpeed',
        valueType: 'REG_SZ',
        target: '0',
        windowsDefault: '1'
      },
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Control Panel\\Mouse',
        name: 'MouseThreshold1',
        valueType: 'REG_SZ',
        target: '0',
        windowsDefault: '6'
      },
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Control Panel\\Mouse',
        name: 'MouseThreshold2',
        valueType: 'REG_SZ',
        target: '0',
        windowsDefault: '10'
      }
    ]
  },
  {
    id: 'windows.visual.disable-taskbar-animations',
    name: 'Desativar animações da barra de tarefas',
    description: 'Desliga animações ao abrir, alternar ou agrupar janelas na barra de tarefas.',
    category: 'visual',
    purpose: 'Tornar a resposta da barra de tarefas mais imediata.',
    benefits: ['Reduz pequenas animações de interface na barra de tarefas.'],
    sideEffects: ['Preferência puramente visual.'],
    evidence: [
      {
        title: 'Opções de Desempenho > Animações na barra de tarefas',
        url: 'https://support.microsoft.com/windows'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'explorer',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo TaskbarAnimations como 1.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced',
        name: 'TaskbarAnimations',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.visual.disable-aero-peek',
    name: 'Desativar visualização rápida da área de trabalho (Aero Peek)',
    description: 'Desativa o efeito de transparência temporária ao pairar no canto direito da barra de tarefas.',
    category: 'visual',
    purpose: 'Evitar acionamento acidental do Peek ao mover o mouse para o canto inferior direito.',
    benefits: ['Menos trocas acidentais de composição visual.'],
    sideEffects: ['Clicar no botão "Mostrar área de trabalho" continua funcionando normalmente.'],
    evidence: [
      {
        title: 'Opções de Desempenho > Habilitar Peek',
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
    reversibilityNote: 'Restaurável definindo EnableAeroPeek como 1.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\DWM',
        name: 'EnableAeroPeek',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.visual.disable-drag-full-windows',
    name: 'Mostrar apenas contorno da janela ao arrastar',
    description: 'Ao mover janelas, desenha apenas a moldura até soltar o mouse.',
    category: 'visual',
    purpose: 'Reduzir redesenho contínuo de conteúdo em hardware antigo ou sessões remotas.',
    benefits: ['Arraste mais leve em GPUs integradas antigas ou RDP.'],
    sideEffects: ['Preferência visual; o conteúdo reaparece ao soltar o clique.'],
    evidence: [
      {
        title: 'Opções de Desempenho > Mostrar conteúdo da janela ao arrastar',
        url: 'https://support.microsoft.com/windows'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'logoff',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo DragFullWindows como "1".',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Control Panel\\Desktop',
        name: 'DragFullWindows',
        valueType: 'REG_SZ',
        target: '0',
        windowsDefault: '1'
      }
    ]
  },

  // ==========================================================================
  // Etapa 3B — Personalização reversível e Ajustes de Sistema elegíveis
  // ==========================================================================
  {
    id: 'windows.personalization.dark-mode',
    name: 'Ativar Modo Escuro no Windows e nos aplicativos',
    description: 'Define o tema escuro padrão para a interface do Windows (barra/Iniciar) e para aplicativos.',
    category: 'visual',
    purpose: 'Reduzir brilho excessivo em ambientes pouco iluminados usando a preferência nativa de tema.',
    benefits: ['Tema escuro consistente no shell do Windows e em aplicativos compatíveis.'],
    sideEffects: ['Preferência puramente visual.'],
    evidence: [
      {
        title: 'Configurações > Personalização > Cores > Escolher o modo',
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
    reversibilityNote: 'Restaurável definindo SystemUsesLightTheme e AppsUseLightTheme como 1.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
        name: 'SystemUsesLightTheme',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      },
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
        name: 'AppsUseLightTheme',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.personalization.accent-on-taskbar',
    name: 'Mostrar cor de destaque no Menu Iniciar e barra de tarefas',
    description: 'Aplica a cor de destaque escolhida pelo usuário ao Menu Iniciar e à barra de tarefas.',
    category: 'visual',
    purpose: 'Personalizar a aparência da barra de tarefas com a cor de destaque do sistema.',
    benefits: ['Destaque visual coerente com o tema escolhido (requer modo escuro ativo no Windows 11).'],
    sideEffects: ['Preferência visual; no Windows 11 só fica visível quando o tema do sistema está em Modo Escuro.'],
    evidence: [
      {
        title: 'Themes\\Personalize\\ColorPrevalence — Personalização de cores',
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
    reversibilityNote: 'Restaurável definindo ColorPrevalence como 0.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
        name: 'ColorPrevalence',
        valueType: 'REG_DWORD',
        target: 1,
        windowsDefault: 0
      }
    ]
  },
  {
    id: 'windows.personalization.accent-on-titlebars',
    name: 'Mostrar cor de destaque nas barras de título e bordas de janelas',
    description: 'Pinta a barra de título e as bordas das janelas ativas com a cor de destaque do Windows.',
    category: 'visual',
    purpose: 'Facilitar a identificação visual imediata de qual janela está ativa.',
    benefits: ['Maior contraste entre a janela em foco e janelas em segundo plano.'],
    sideEffects: ['Preferência puramente visual.'],
    evidence: [
      {
        title: 'DWM\\ColorPrevalence — Personalização de cores',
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
    reversibilityNote: 'Restaurável definindo DWM\\ColorPrevalence como 0.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\DWM',
        name: 'ColorPrevalence',
        valueType: 'REG_DWORD',
        target: 1,
        windowsDefault: 0
      }
    ]
  },
  {
    id: 'windows.desktop.show-user-files-icon',
    name: 'Exibir ícone "Arquivos do Usuário" na Área de Trabalho',
    description: 'Adiciona o ícone oficial da pasta pessoal do usuário na área de trabalho.',
    category: 'visual',
    purpose: 'Acesso rápido às pastas Documentos, Downloads e Imagens diretamente da área de trabalho.',
    benefits: ['Atalho oficial do shell do Windows.'],
    sideEffects: ['Preferência puramente visual.'],
    evidence: [
      {
        title: 'Configurações de ícones da área de trabalho — Microsoft Support',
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
    reversibilityNote: 'Restaurável definindo o valor como 1 (oculto).',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\HideDesktopIcons\\NewStartPanel',
        name: '{59031a47-3f72-44a7-89c5-5595fe6b30ee}',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.desktop.show-control-panel-icon',
    name: 'Exibir ícone "Painel de Controle" na Área de Trabalho',
    description: 'Adiciona o ícone oficial do Painel de Controle clássico na área de trabalho.',
    category: 'visual',
    purpose: 'Acesso direto a ferramentas clássicas do sistema sem precisar buscar no Menu Iniciar.',
    benefits: ['Atalho oficial do shell do Windows.'],
    sideEffects: ['Preferência puramente visual.'],
    evidence: [
      {
        title: 'Configurações de ícones da área de trabalho — Microsoft Support',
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
    reversibilityNote: 'Restaurável definindo o valor como 1 (oculto).',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\HideDesktopIcons\\NewStartPanel',
        name: '{5399E694-6CE5-4D6C-8FCE-1D8870FDCBA0}',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.system.enable-long-paths',
    name: 'Habilitar caminhos longos no Windows (>260 caracteres)',
    description: 'Remove o limite legado MAX_PATH de 260 caracteres para aplicativos compatíveis com caminhos longos.',
    category: 'system',
    purpose: 'Evitar erros de caminho longo em repositórios Git, projetos Node/Python e backups profundos.',
    benefits: ['Maior compatibilidade em projetos de desenvolvimento e estruturas de pastas extensas.'],
    sideEffects: ['Requer execução como Administrador; aplicativos legados sem manifesto longPathAware continuam usando 260 caracteres.'],
    evidence: [
      {
        title: 'Maximum File Path Limitation — Microsoft Learn',
        url: 'https://learn.microsoft.com/windows/win32/fileio/maximum-file-path-limitation'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: true,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo LongPathsEnabled como 0.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKLM',
        key: 'SYSTEM\\CurrentControlSet\\Control\\FileSystem',
        name: 'LongPathsEnabled',
        valueType: 'REG_DWORD',
        target: 1,
        windowsDefault: 0
      }
    ]
  },
  {
    id: 'windows.system.disable-fast-startup',
    name: 'Desativar Inicialização Rápida (Fast Startup)',
    description: 'Faz o desligamento encerrar completamente o kernel em vez de hibernar a sessão do sistema.',
    category: 'power',
    purpose: 'Evitar travamentos de driver pós-desligamento e problemas de montagem de disco em dual-boot.',
    benefits: ['Garante reinicialização limpa de drivers e facilita acesso a partições NTFS em dual-boot.'],
    sideEffects: ['O tempo de inicialização após desligar pode aumentar alguns segundos.'],
    evidence: [
      {
        title: 'HiberbootEnabled — Fast Startup no Windows',
        url: 'https://learn.microsoft.com/windows-hardware/drivers/kernel/distinguishing-fast-startup-from-wake-from-hibernation'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'moderate',
    requiresAdmin: true,
    restart: 'reboot',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável definindo HiberbootEnabled como 1.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKLM',
        key: 'SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power',
        name: 'HiberbootEnabled',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: 1
      }
    ]
  },
  {
    id: 'windows.edge.disable-startup-boost',
    name: 'Desativar inicialização em segundo plano e Startup Boost do Edge',
    description: 'Aplica política oficial para impedir que o Microsoft Edge permaneça ativo em segundo plano após fechado.',
    category: 'background',
    purpose: 'Reduzir consumo de RAM e processos em segundo plano quando o Microsoft Edge não está aberto.',
    benefits: ['Menos processos residentes do Edge em segundo plano.'],
    sideEffects: ['A primeira abertura do Microsoft Edge após iniciar o PC pode levar um instante a mais.'],
    evidence: [
      {
        title: 'Microsoft Edge Browser Policy Documentation — StartupBoostEnabled / BackgroundModeEnabled',
        url: 'https://learn.microsoft.com/deployedge/microsoft-edge-policies#startupboostenabled'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: true,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável removendo as políticas StartupBoostEnabled e BackgroundModeEnabled.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKLM',
        key: 'SOFTWARE\\Policies\\Microsoft\\Edge',
        name: 'StartupBoostEnabled',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: null
      },
      {
        kind: 'registry',
        hive: 'HKLM',
        key: 'SOFTWARE\\Policies\\Microsoft\\Edge',
        name: 'BackgroundModeEnabled',
        valueType: 'REG_DWORD',
        target: 0,
        windowsDefault: null
      }
    ]
  },
  {
    id: 'windows.edge.hide-first-run',
    name: 'Ocultar tela de primeira execução do Microsoft Edge',
    description: 'Suprime o assistente inicial de boas-vindas do Microsoft Edge via política oficial.',
    category: 'suggestions',
    purpose: 'Evitar telas de introdução e importação automática ao abrir o Edge pela primeira vez em um perfil.',
    benefits: ['Abertura direta do navegador sem assistente promocional.'],
    sideEffects: ['Requer execução como Administrador.'],
    evidence: [
      {
        title: 'Microsoft Edge Policy — HideFirstRunExperience',
        url: 'https://learn.microsoft.com/deployedge/microsoft-edge-policies#hidefirstrunexperience'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'safe',
    requiresAdmin: true,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável removendo o valor HideFirstRunExperience.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKLM',
        key: 'SOFTWARE\\Policies\\Microsoft\\Edge',
        name: 'HideFirstRunExperience',
        valueType: 'REG_DWORD',
        target: 1,
        windowsDefault: null
      }
    ]
  },
  {
    id: 'windows.privacy.required-diagnostic-data',
    name: 'Limitar dados de diagnóstico ao nível Obrigatório',
    description: 'Define a política AllowTelemetry para 1 (Obrigatório), suportada em todas as edições (Home, Pro, Enterprise e LTSC).',
    category: 'privacy',
    purpose: 'Desativar envio de dados opcionais de diagnóstico sem aplicar níveis não suportados em Windows Home/Pro.',
    benefits: ['Reduz telemetria ao mínimo oficial suportado em todas as edições do Windows.'],
    sideEffects: ['Programa Windows Insider exige diagnóstico opcional se utilizado.'],
    evidence: [
      {
        title: 'Configure Windows diagnostic data — Microsoft Learn',
        url: 'https://learn.microsoft.com/windows/privacy/configure-windows-diagnostic-data-in-your-organization',
        note: 'Nível 1 (Required) é respeitado em Home, Pro, Enterprise e LTSC.'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    risk: 'moderate',
    requiresAdmin: true,
    restart: 'none',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável removendo o valor AllowTelemetry.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKLM',
        key: 'SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection',
        name: 'AllowTelemetry',
        valueType: 'REG_DWORD',
        target: 1,
        windowsDefault: null
      }
    ]
  },
  {
    id: 'windows.keyboard.numlock-on-startup',
    name: 'Manter Num Lock ativado ao iniciar sessão',
    description: 'Define o indicador inicial do teclado do usuário para manter o teclado numérico (Num Lock) ligado.',
    category: 'system',
    purpose: 'Evitar precisar ativar Num Lock manualmente a cada login em desktops.',
    benefits: ['Preferência individual de teclado sem alterar opções de acessibilidade.'],
    sideEffects: ['Em notebooks compactos sem teclado numérico dedicado, pode ativar sobreposição de teclas numéricas.'],
    evidence: [
      {
        title: 'InitialKeyboardIndicators — Control Panel\\Keyboard',
        url: 'https://learn.microsoft.com/troubleshoot/windows-client/shell-experience/num-lock-state-at-logon'
      }
    ],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041, chassis: ['desktop'] },
    risk: 'safe',
    requiresAdmin: false,
    restart: 'logoff',
    dependencies: [],
    conflicts: [],
    reversible: true,
    reversibilityNote: 'Restaurável ao valor anterior registrado no snapshot.',
    changes: [
      {
        kind: 'registry',
        hive: 'HKCU',
        key: 'Control Panel\\Keyboard',
        name: 'InitialKeyboardIndicators',
        valueType: 'REG_SZ',
        target: '2',
        windowsDefault: '0'
      }
    ]
  }
];
