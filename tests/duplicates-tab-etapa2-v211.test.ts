import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CLEANUP_REDIRECT_IDS,
  findGroupForRoute,
  isValidRouteId,
  NAV_GROUPS,
  resolveSidebarActiveId
} from '../src/renderer/lib/navigation';
import { useAppStore } from '../src/renderer/stores/useAppStore';
import { Sidebar } from '../src/renderer/components/Sidebar';
import { CleanupPage } from '../src/renderer/pages/CleanupPage';

describe('v2.1.1 Etapa 2 — Arquivos duplicados como aba da Limpeza', () => {
  beforeEach(() => {
    useAppStore.setState({
      route: 'overview',
      cleanupTab: 'assisted',
      pendingDuplicatesRoot: null
    });
  });

  it('remove "Arquivos duplicados" como item próprio da sidebar e mantém redirecionamento para Limpeza', () => {
    const maintainGroup = NAV_GROUPS.find((g) => g.id === 'maintain');
    expect(maintainGroup?.itemIds).toEqual(['cleanup', 'debloat', 'apps', 'drivers', 'tools']);
    expect(maintainGroup?.itemIds).not.toContain('duplicates');
    expect(CLEANUP_REDIRECT_IDS).toContain('duplicates');
    expect(isValidRouteId('duplicates')).toBe(true);
    expect(resolveSidebarActiveId('duplicates')).toBe('cleanup');
    expect(findGroupForRoute('duplicates')).toBe('maintain');

    const sidebarHtml = renderToStaticMarkup(
      React.createElement(Sidebar, {
        route: 'cleanup',
        collapsed: false,
        version: '2.1.1',
        theme: 'dark',
        loadingSystem: false,
        onSelectRoute: () => {},
        onToggleCollapse: () => {},
        onRefreshSystemInfo: () => {},
        onToggleTheme: () => {}
      })
    );
    expect(sidebarHtml).not.toContain('Arquivos duplicados');
    expect(sidebarHtml).toMatch(/aria-current="page"[^>]*>.*?Limpeza/);
  });

  it('redireciona rota legada "duplicates" para Limpeza com a aba Arquivos duplicados selecionada', () => {
    useAppStore.getState().setRoute('duplicates');
    const state = useAppStore.getState();
    expect(state.route).toBe('cleanup');
    expect(state.cleanupTab).toBe('duplicates');
  });

  it('atalho da Análise de disco abre Limpeza na aba Arquivos duplicados com a pasta pré-selecionada', () => {
    useAppStore.getState().openDuplicatesWithRoot('D:\\Fotos\\Viagem');
    const state = useAppStore.getState();
    expect(state.route).toBe('cleanup');
    expect(state.cleanupTab).toBe('duplicates');
    expect(state.pendingDuplicatesRoot).toBe('D:\\Fotos\\Viagem');
    expect(useAppStore.getState().consumePendingDuplicatesRoot()).toBe('D:\\Fotos\\Viagem');
    expect(useAppStore.getState().pendingDuplicatesRoot).toBeNull();
  });

  it('renderiza a 4ª aba "Arquivos duplicados" dentro de CleanupPage e seleciona a aba solicitada', () => {
    const html = renderToStaticMarkup(React.createElement(CleanupPage, { initialTab: 'duplicates' }));
    expect(html).toContain('Limpeza assistida');
    expect(html).toContain('Deep Clean (Rápida / Profunda / Personalizada)');
    expect(html).toContain('Análise de armazenamento');
    expect(html).toContain('Arquivos duplicados');
    expect(html).toMatch(/aria-selected="true"[^>]*>.*?Arquivos duplicados/);
  });

  it('não cancela busca de duplicados ao trocar de aba e indica busca em andamento no rótulo da aba', () => {
    const cleanupSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/renderer/pages/CleanupPage.tsx'),
      'utf8'
    );
    const duplicatesTabSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/renderer/components/duplicates/DuplicatesTab.tsx'),
      'utf8'
    );
    const historySectionSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/renderer/components/history/DuplicateRemovalsHistorySection.tsx'),
      'utf8'
    );

    // CleanupPage acompanha progresso em segundo plano e sinaliza no rótulo da aba
    expect(cleanupSource).toContain('Arquivos duplicados (buscando…)');
    expect(cleanupSource).toContain('window.coreshift.duplicates');
    expect(cleanupSource).toContain('api.onProgress');
    expect(cleanupSource).not.toContain('duplicates.cancel');

    // DuplicatesTab recarrega status/resultado ao montar e apenas desinscreve o listener no unmount (sem cancelar a busca)
    expect(duplicatesTabSource).toMatch(/api\s*\.status\(\)/);
    expect(duplicatesTabSource).toContain('return unsub;');
    expect(duplicatesTabSource).not.toMatch(/return\s*\(\)\s*=>\s*\{[^}]*cancel\(/);

    // Histórico oferece atalho direto para a aba Arquivos duplicados na Limpeza
    expect(historySectionSource).toContain('Abrir Arquivos duplicados');
    expect(historySectionSource).toContain("setRoute('duplicates')");
  });
});
