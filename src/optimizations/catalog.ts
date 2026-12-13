import type { OptimizationDefinition } from '@shared/types/optimization';
import { VISUAL_DESKTOP_OPTIMIZATIONS } from './categories/visual-desktop';
import { PRIVACY_SUGGESTIONS_SEARCH_OPTIMIZATIONS } from './categories/privacy-suggestions-search';
import { GAMING_POWER_BACKGROUND_OPTIMIZATIONS } from './categories/gaming-power-background';
import { SYSTEM_EXPLORER_OPTIMIZATIONS } from './categories/system-explorer';

/**
 * Catálogo declarativo de otimizações do CoreShift.
 *
 * Princípios:
 *  - Apenas chaves oficiais e documentadas do Windows.
 *  - Classificação conservadora: popularidade na internet não torna um ajuste "seguro".
 *  - Sem promessas infundadas de ganho de FPS ou redução mágica de latência.
 *  - Os itens ficam divididos por categoria em `src/optimizations/categories/`.
 */
export const OPTIMIZATION_CATALOG: readonly OptimizationDefinition[] = [
  ...VISUAL_DESKTOP_OPTIMIZATIONS,
  ...PRIVACY_SUGGESTIONS_SEARCH_OPTIMIZATIONS,
  ...GAMING_POWER_BACKGROUND_OPTIMIZATIONS,
  ...SYSTEM_EXPLORER_OPTIMIZATIONS
];
