import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  filterHistoryOperations,
  loadHistorySections,
  type HistoryLoadSources,
  type HistorySectionKey
} from '@renderer/lib/history-loader';
import { HistoryOperationsLogsPanels } from '@renderer/components/history/HistoryOperationsLogsPanels';
import type { OperationRecord } from '@shared/types/app';

function makeBaseSources(): HistoryLoadSources {
  return {
    loadSnapshots: async () => [
      {
        id: 'snap-1',
        createdAt: Date.now(),
        label: 'Otimização real',
        sourceProfile: 'balanced',
        optimizationCount: 1,
        revertedCount: 0,
        sha256: 'a'.repeat(64),
        integrityOk: true
      }
    ],
    loadDebloat: async () => [],
    loadDuplicates: async () => [],
    loadMaintenance: async () => [],
    loadLogs: async () => [],
    loadOperations: async () => [
      {
        id: 'op-detect-1',
        ts: Date.now() - 1000,
        kind: 'detection',
        optimizationIds: ['opt-1'],
        summary: 'Detecção automática rotineira'
      },
      {
        id: 'op-apply-1',
        ts: Date.now() - 2000,
        kind: 'apply',
        optimizationIds: ['opt-1'],
        summary: 'Alteração real registrada'
      }
    ]
  };
}

describe('v3.0.0 Etapa 7 — Resiliência do Histórico (6 fontes) e filtro de detecções', () => {
  const cases: Array<{ key: HistorySectionKey; prop: keyof HistoryLoadSources }> = [
    { key: 'snapshots', prop: 'loadSnapshots' },
    { key: 'debloat', prop: 'loadDebloat' },
    { key: 'duplicates', prop: 'loadDuplicates' },
    { key: 'maintenance', prop: 'loadMaintenance' },
    { key: 'logs', prop: 'loadLogs' },
    { key: 'operations', prop: 'loadOperations' }
  ];

  for (const { key, prop } of cases) {
    it(`quando a fonte "${key}" falha, as outras 5 carregam normalmente e o erro aparece só em "${key}"`, async () => {
      const sources = makeBaseSources();
      sources[prop] = async () => {
        throw new Error(`FAIL_${key}`);
      };

      const res = await loadHistorySections(sources);
      expect(Object.keys(res.errors)).toEqual([key]);
      expect(res.errors[key]).toBeTruthy();

      // Todas as outras 5 fontes vieram preenchidas (não-nulas)
      if (key !== 'snapshots') expect(res.snapshots).not.toBeNull();
      if (key !== 'debloat') expect(res.debloatSnapshots).not.toBeNull();
      if (key !== 'duplicates') expect(res.duplicateRemovals).not.toBeNull();
      if (key !== 'maintenance') expect(res.maintenanceRuns).not.toBeNull();
      if (key !== 'logs') expect(res.logs).not.toBeNull();
      if (key !== 'operations') expect(res.operations).not.toBeNull();
    });
  }

  it('oculta execuções de detecção por padrão e exibe alterações reais + contador de detecções no painel', () => {
    const ops: OperationRecord[] = [
      { id: '1', ts: Date.now(), kind: 'detection', optimizationIds: ['a'], summary: 'Detecção automática' },
      { id: '2', ts: Date.now(), kind: 'apply', optimizationIds: ['a'], summary: 'Alteração real aplicada' }
    ];

    const filtered = filterHistoryOperations(ops, false);
    expect(filtered.detectionCount).toBe(1);
    expect(filtered.visibleOperations).toHaveLength(1);
    expect(filtered.visibleOperations[0]!.id).toBe('2');

    const html = renderToStaticMarkup(
      createElement(HistoryOperationsLogsPanels, {
        operations: ops,
        logs: [],
        level: 'all',
        onChangeLevel: () => {},
        onOpenLogsFolder: () => {}
      })
    );
    expect(html).toContain('Alteração real aplicada');
    expect(html).not.toContain('Detecção automática');
    expect(html).toContain('Mostrar detecções (1)');
  });
});
