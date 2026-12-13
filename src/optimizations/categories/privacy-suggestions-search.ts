import type { OptimizationDefinition } from '@shared/types/optimization';

export const PRIVACY_SUGGESTIONS_SEARCH_OPTIMIZATIONS: readonly OptimizationDefinition[] = [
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
  }
];
