import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@shared/constants/app';

const mockState = {
  route: 'overview' as const,
  appInfo: null,
  settings: { ...DEFAULT_SETTINGS },
  systemInfo: null,
  loadingSystem: false,
  systemError: null,
  samples: [
    {
      t: Date.now() - 2000,
      cpu: { usagePct: 21.4, perCorePct: [20, 22], freqMHz: 4800 },
      memory: {
        usedBytes: 15 * 1024 ** 3,
        totalBytes: 32 * 1024 ** 3,
        availableBytes: 17 * 1024 ** 3,
        committedBytes: null,
        commitLimitBytes: null,
        cachedBytes: null
      },
      gpu: { usagePct: 18, dedicatedUsedBytes: 2.5 * 1024 ** 3 },
      disk: { readBps: 500000, writeBps: 200000, activePct: 3 },
      net: { downBps: 240000, upBps: 90000 },
      thermalZoneC: 51,
      processes: 180,
      threads: 2100,
      uptimeSec: 18000
    },
    {
      t: Date.now(),
      cpu: { usagePct: 24.5, perCorePct: [24, 25], freqMHz: 4850 },
      memory: {
        usedBytes: 16 * 1024 ** 3,
        totalBytes: 32 * 1024 ** 3,
        availableBytes: 16 * 1024 ** 3,
        committedBytes: null,
        commitLimitBytes: null,
        cachedBytes: null
      },
      gpu: { usagePct: 25, dedicatedUsedBytes: 2.8 * 1024 ** 3 },
      disk: { readBps: 850000, writeBps: 320000, activePct: 4 },
      net: { downBps: 256000, upBps: 96000 },
      thermalZoneC: 52,
      processes: 182,
      threads: 2110,
      uptimeSec: 18002
    }
  ],
  optimizations: [
    {
      id: 'windows.visual.transparency',
      name: 'Desativar transparência',
      description: 'Desliga efeitos de transparência do Windows.',
      category: 'visual' as const,
      purpose: 'Reduzir custo gráfico.',
      benefits: ['Menor carga no DWM.'],
      sideEffects: ['Superfícies sólidas.'],
      evidence: [],
      compatibility: { os: ['win10' as const, 'win11' as const], minBuild: 19041 },
      risk: 'safe' as const,
      requiresAdmin: false,
      restart: 'none' as const,
      dependencies: [],
      conflicts: [],
      reversible: true,
      changes: []
    }
  ],
  detections: {
    'windows.visual.transparency': {
      id: 'windows.visual.transparency',
      state: 'applied' as const,
      observations: [],
      compatibility: [],
      detectedAt: Date.now()
    }
  },
  detecting: false,
  simulationPlan: null,
  simulating: false,
  setRoute: () => {},
  bootstrap: async () => {},
  refreshSystemInfo: async () => {},
  pushSample: () => {},
  updateSettings: async () => {},
  setAutostart: async () => {},
  detectOptimizations: async () => {},
  simulateOptimizations: async () => ({
    items: [],
    warnings: [],
    requiresAdmin: false,
    restartRequired: 'none' as const
  }),
  clearSimulation: () => {}
};

vi.mock('@renderer/stores/useAppStore', () => ({
  useAppStore: (selector: (s: typeof mockState) => unknown) => selector(mockState)
}));

import { OverviewPage } from '@renderer/pages/OverviewPage';

const LOTE1_FILES = [
  'src/renderer/pages/OverviewPage.tsx',
  'src/renderer/components/TelemetryChart.tsx'
];

describe('Etapa 4 — Lote 1 (Visão geral: faixa de telemetria, otimizações aplicadas e aceite)', () => {
  it('cumpre regras de aceite estáticas em OverviewPage e TelemetryChart (sem card, sem <button> cru, sem style com cor, sem uppercase)', () => {
    for (const rel of LOTE1_FILES) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(src, `${rel} não deve usar className="card"`).not.toMatch(/\bcard(?:-elevated)?\b/);
      expect(src, `${rel} não deve usar <button> cru`).not.toMatch(/<button\b/);
      expect(src, `${rel} não deve usar style={{}} com cor`).not.toMatch(
        /style=\{\{[^}]*(?:backgroundColor|borderColor|\bcolor\s*:)/
      );
      expect(src, `${rel} não deve usar uppercase`).not.toMatch(/\buppercase\b/);
      expect(src, `${rel} não deve usar "com sucesso"`).not.toMatch(/com sucesso/i);
      expect(src, `${rel} não deve usar prefixo antigo de aviso`).not.toContain(
        'Aviso na coleta do sistema:'
      );
    }
  });

  it('renderiza faixa de telemetria em 4 colunas, sparklines em --text-primary, Otimizações aplicadas e botão Criar ponto de restauração', () => {
    const html = renderToStaticMarkup(React.createElement(OverviewPage));
    expect(html).toContain('Processador');
    expect(html).toContain('Memória');
    expect(html).toContain('Placa de vídeo');
    expect(html).toContain('Rede');
    expect(html).toContain('cs-display');
    expect(html).toContain('stroke="var(--text-primary)"');
    expect(html).toContain('Otimizações aplicadas');
    expect(html).toContain('Desativar transparência');
    expect(html).toContain('Segura');
    expect(html).toContain('Aplicada');
    expect(html).toContain('Criar ponto de restauração');
  });
});
