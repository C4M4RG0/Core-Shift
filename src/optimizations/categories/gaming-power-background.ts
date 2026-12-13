import type { OptimizationDefinition } from '@shared/types/optimization';

export const GAMING_POWER_BACKGROUND_OPTIMIZATIONS: readonly OptimizationDefinition[] = [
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
  }
];
