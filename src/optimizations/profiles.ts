import type { OptimizationProfile } from '@shared/types/backup';

/**
 * Perfis predefinidos de otimização (Seção 16).
 * Selecionar um perfil NUNCA aplica alterações automaticamente:
 * apenas carrega os itens recomendados para simulação e confirmação explícita do usuário.
 */
export const OPTIMIZATION_PROFILES: readonly OptimizationProfile[] = [
  {
    id: 'balanced',
    name: 'Equilibrado',
    description: 'Prioriza estabilidade, limpeza visual de sugestões e Modo de Jogo nativo do Windows.',
    optimizationIds: [
      'windows.suggestions.start-menu',
      'windows.suggestions.tips',
      'windows.suggestions.settings-app',
      'windows.gaming.game-mode'
    ]
  },
  {
    id: 'gaming',
    name: 'Gaming',
    description: 'Prioriza Modo de Jogo, desativa Game DVR em segundo plano e remove distrações sem afetar segurança.',
    optimizationIds: [
      'windows.gaming.game-mode',
      'windows.gaming.disable-game-dvr',
      'windows.suggestions.start-menu',
      'windows.suggestions.tips',
      'windows.visual.window-animations'
    ]
  },
  {
    id: 'productivity',
    name: 'Produtividade',
    description: 'Foca em privacidade, busca local sem Bing e interface livre de sugestões promocionais.',
    optimizationIds: [
      'windows.suggestions.start-menu',
      'windows.suggestions.tips',
      'windows.suggestions.settings-app',
      'windows.privacy.advertising-id',
      'windows.privacy.tailored-experiences',
      'windows.search.disable-web-suggestions'
    ]
  },
  {
    id: 'power-saver',
    name: 'Baixo consumo',
    description: 'Reduz composição visual (transparência e animações) e gravação contínua em segundo plano.',
    optimizationIds: [
      'windows.visual.transparency',
      'windows.visual.window-animations',
      'windows.gaming.disable-game-dvr',
      'windows.suggestions.start-menu',
      'windows.suggestions.tips'
    ]
  },
  {
    id: 'custom',
    name: 'Personalizado',
    description: 'Permite selecionar individualmente cada otimização desejada.',
    optimizationIds: []
  }
];
