import type { OptimizationDefinition } from '@shared/types/optimization';

export const SYSTEM_EXPLORER_OPTIMIZATIONS: readonly OptimizationDefinition[] = [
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
