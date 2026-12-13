import type { OptimizationDefinition } from '@shared/types/optimization';

export const VISUAL_DESKTOP_OPTIMIZATIONS: readonly OptimizationDefinition[] = [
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
  }
];
