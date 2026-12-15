import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  findGroupForRoute,
  HARDWARE_TAB_IDS,
  isHardwareRoute,
  isValidRouteId,
  NAV_BY_ID,
  NAV_FOOTER_IDS,
  NAV_GROUPS,
  resolveHardwareTab,
  resolveSidebarActiveId,
  type RouteId
} from '../src/renderer/lib/navigation';
import { Sidebar } from '../src/renderer/components/Sidebar';
import { HardwareHubPage } from '../src/renderer/pages/HardwareHubPage';

const LEGACY_ROUTES: RouteId[] = [
  'overview',
  'cpu',
  'gpu',
  'memory',
  'storage',
  'network',
  'processes',
  'optimizations',
  'gaming',
  'power',
  'privacy',
  'debloat',
  'services',
  'startup',
  'cleanup',
  'apps',
  'drivers',
  'diagnostics',
  'benchmarks',
  'tools',
  'history',
  'settings'
];

describe('Etapa 3 — Navegação por intenção, hub Hardware e estrutura de janela', () => {
  it('mantém todas as 22 rotas legadas mais "hardware" navegáveis', () => {
    for (const route of [...LEGACY_ROUTES, 'hardware' as RouteId]) {
      expect(isValidRouteId(route)).toBe(true);
      expect(NAV_BY_ID[route]).toBeDefined();
    }
    expect(isValidRouteId('rota-inexistente')).toBe(false);
  });

  it('organiza os grupos da sidebar por intenção e mantém Restauração/Configurações no rodapé', () => {
    expect(NAV_GROUPS.map((g) => ({ id: g.id, label: g.label, items: g.itemIds }))).toEqual([
      {
        id: 'monitor',
        label: 'Monitorar',
        items: ['hardware', 'network', 'processes', 'diagnostics', 'benchmarks']
      },
      {
        id: 'optimize',
        label: 'Otimizar',
        items: ['optimizations', 'gaming', 'power', 'privacy', 'services', 'startup']
      },
      {
        id: 'maintain',
        label: 'Limpar e manter',
        items: ['cleanup', 'debloat', 'apps', 'drivers', 'tools']
      }
    ]);

    expect(NAV_FOOTER_IDS).toEqual(['history', 'settings']);
    expect(NAV_BY_ID.history.sidebarLabel).toBe('Restauração');
    expect(NAV_BY_ID.history.label).toBe('Histórico e restauração');
  });

  it('unifica CPU, GPU, Memória e Armazenamento sob Hardware mantendo rotas legadas válidas', () => {
    expect(isHardwareRoute('hardware')).toBe(true);
    expect(resolveHardwareTab('hardware')).toBe('cpu');
    expect(resolveSidebarActiveId('hardware')).toBe('hardware');
    expect(findGroupForRoute('hardware')).toBe('monitor');

    for (const tab of HARDWARE_TAB_IDS) {
      expect(isHardwareRoute(tab)).toBe(true);
      expect(resolveHardwareTab(tab)).toBe(tab);
      expect(resolveSidebarActiveId(tab)).toBe('hardware');
      expect(findGroupForRoute(tab)).toBe('monitor');
    }

    expect(isHardwareRoute('overview')).toBe(false);
    expect(findGroupForRoute('optimizations')).toBe('optimize');
    expect(findGroupForRoute('drivers')).toBe('maintain');
    expect(isValidRouteId('duplicates')).toBe(true);
    expect(resolveSidebarActiveId('duplicates')).toBe('cleanup');
    expect(findGroupForRoute('duplicates')).toBe('maintain');
    expect(findGroupForRoute('history')).toBeNull();
    expect(findGroupForRoute('settings')).toBeNull();
  });

  it('garante que todas as rotas disparadas pelo ícone da bandeja (tray) são válidas', () => {
    const traySource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/main/tray.ts'),
      'utf8'
    );
    const matches = [...traySource.matchAll(/onNavigate\('([^']+)'\)/g)].map((m) => m[1] ?? '');
    expect(matches.length).toBeGreaterThanOrEqual(4);
    for (const route of matches) {
      expect(isValidRouteId(route)).toBe(true);
    }
  });

  it('renderiza a sidebar em ordem visual de Tab, sem "Central do Windows" e sem uppercase nos grupos', () => {
    const html = renderToStaticMarkup(
      React.createElement(Sidebar, {
        route: 'gpu',
        collapsed: false,
        version: '2.0.0',
        theme: 'dark',
        loadingSystem: false,
        onSelectRoute: () => {},
        onToggleCollapse: () => {},
        onRefreshSystemInfo: () => {},
        onToggleTheme: () => {}
      })
    );

    expect(html).not.toContain('Central do Windows');
    expect(html).not.toContain('uppercase');
    expect(html).toContain('Restauração');
    expect(html).toContain('Configurações');
    expect(html).toContain('v2.0.0');

    // Quando a rota ativa é 'gpu', o item 'Hardware' fica marcado como ativo e o grupo Monitorar fica expandido
    expect(html).toMatch(/aria-current="page"[^>]*>.*?Hardware/);

    // Ordem visual de Tab: marca/recolher -> Visão geral -> Monitorar -> Otimizar -> Limpar e manter -> Restauração -> Configurações -> Atualizar -> Tema
    const orderedLabels = [
      'Recolher menu lateral',
      'Visão geral',
      'Monitorar',
      'Otimizar',
      'Limpar e manter',
      'Restauração',
      'Configurações',
      'Atualizar inventário de hardware',
      'Alternar para tema claro'
    ];
    let lastIndex = -1;
    for (const label of orderedLabels) {
      const idx = html.indexOf(label);
      expect(idx, `esperava encontrar "${label}" na sidebar`).toBeGreaterThan(lastIndex);
      lastIndex = idx;
    }
  });

  it('renderiza HardwareHubPage com as 4 abas e seleciona a aba correspondente à rota', () => {
    const html = renderToStaticMarkup(
      React.createElement(HardwareHubPage, {
        activeTab: 'gpu',
        onSelectTab: () => {}
      })
    );

    expect(html).toContain('Processador');
    expect(html).toContain('Placa de vídeo');
    expect(html).toContain('Memória RAM');
    expect(html).toContain('Armazenamento');
    expect(html).toMatch(/aria-selected="true"[^>]*>.*?Placa de vídeo/);
  });
});
