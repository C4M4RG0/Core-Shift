import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  formatApplySummaryPt,
  formatCountSummaryPt,
  formatDeepCleanSummaryPt,
  formatRevertSummaryPt,
  joinPtList,
  pluralPt
} from '@shared/lib/plural-pt';
import {
  formatApplyItemProblemPt,
  formatApplyPanelHeading,
  resolveApplyPanelTone,
  resolveSimulationItemBadgeState,
  shouldShowRestartExplorerButton
} from '@renderer/lib/optimization-report';
import { BackupService } from '@core/backup/backup-service';
import { OptimizationEngine } from '@core/optimization-engine/engine';
import type { RegistryReader } from '@core/optimization-engine/registry-reader';
import type { RegistryWriter } from '@core/optimization-engine/registry-writer';
import { CoreDatabase } from '@core/storage/database';
import { OPTIMIZATION_CATALOG } from '@optimizations/catalog';
import type { ApplyExecutionReport } from '@shared/types/backup';
import type { SystemContext } from '@shared/types/optimization';

const TEST_CTX: SystemContext = {
  build: 26300,
  isWindows11: true,
  chassis: 'desktop',
  editionId: 'Professional',
  userIsAdmin: true,
  gpuVendors: ['NVIDIA']
};

describe('v2.0.2 Etapa 3 — Relatório de execução, helper de plural pt-BR e selo da revisão', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('helper de plural pt-BR omite contagens zeradas e elimina "(s)"', () => {
    expect(pluralPt(1, 'aplicada', 'aplicadas')).toBe('1 aplicada');
    expect(pluralPt(2, 'aplicada', 'aplicadas')).toBe('2 aplicadas');
    expect(pluralPt(0, 'item', 'itens')).toBe('0 itens');

    expect(joinPtList(['1 aplicada'])).toBe('1 aplicada');
    expect(joinPtList(['2 aplicadas', '1 desfeita por falha'])).toBe('2 aplicadas e 1 desfeita por falha');
    expect(joinPtList(['2 aplicadas', '1 ignorada', '1 erro'])).toBe('2 aplicadas, 1 ignorada e 1 erro');

    expect(formatApplySummaryPt({ applied: 2, skipped: 0, rolledBack: 1, failed: 0 })).toBe(
      '2 aplicadas e 1 desfeita por falha.'
    );
    expect(formatApplySummaryPt({ applied: 1, skipped: 0, rolledBack: 0, failed: 0 })).toBe('1 aplicada.');
    expect(formatApplySummaryPt({ applied: 0, skipped: 0, rolledBack: 1, failed: 1 })).toBe(
      '1 desfeita por falha e 1 erro.'
    );
    expect(formatApplySummaryPt({ applied: 0, skipped: 0, rolledBack: 0, failed: 0 })).toBe(
      'nenhuma alteração aplicada.'
    );

    expect(formatRevertSummaryPt({ reverted: 1, skipped: 0, failed: 0 })).toBe('1 revertida.');
    expect(formatRevertSummaryPt({ reverted: 2, skipped: 1, failed: 1 })).toBe(
      '2 revertidas, 1 já revertida e 1 falha.'
    );

    expect(formatDeepCleanSummaryPt({ quarantined: 3, deleted: 0, skipped: 1, failed: 0 })).toBe(
      '3 em quarentena e 1 ignorado.'
    );

    expect(
      formatCountSummaryPt(
        [{ count: 0, singular: 'item', plural: 'itens' }],
        'nenhum item'
      )
    ).toBe('nenhum item');
  });

  it('escolhe o tom do painel corretamente (verde só em sucesso total, aviso em parcial, erro quando 0 aplicadas)', () => {
    // Sucesso total -> verde ('success')
    expect(resolveApplyPanelTone({ applied: 2, skipped: 0, rolledBack: 0, failed: 0 })).toBe('success');
    expect(formatApplyPanelHeading({ applied: 2, skipped: 0, rolledBack: 0, failed: 0 })).toBe(
      'Execução concluída: 2 aplicadas.'
    );

    // Sucesso parcial com reversão -> aviso ('warning' / --risk-moderate)
    expect(resolveApplyPanelTone({ applied: 2, skipped: 0, rolledBack: 1, failed: 0 })).toBe('warning');
    expect(formatApplyPanelHeading({ applied: 2, skipped: 0, rolledBack: 1, failed: 0 })).toBe(
      'Execução concluída com avisos: 2 aplicadas e 1 desfeita por falha.'
    );

    // Falha total (0 aplicadas, 1 revertida por falha) -> erro ('danger')
    expect(resolveApplyPanelTone({ applied: 0, skipped: 0, rolledBack: 1, failed: 0 })).toBe('danger');
    expect(formatApplyPanelHeading({ applied: 0, skipped: 0, rolledBack: 1, failed: 0 })).toBe(
      'Falha na execução: 1 desfeita por falha.'
    );

    // Falha total (0 aplicadas, 1 erro) -> erro ('danger')
    expect(resolveApplyPanelTone({ applied: 0, skipped: 0, rolledBack: 0, failed: 1 })).toBe('danger');

    // Apenas ignoradas (sem erros nem aplicadas) -> aviso ('warning')
    expect(resolveApplyPanelTone({ applied: 0, skipped: 2, rolledBack: 0, failed: 0 })).toBe('warning');
  });

  it('formata problemas em pt-BR sem expor "rolled-back" e mostra botão Reiniciar Explorer só quando item aplicado exige', () => {
    const rolledMsg = formatApplyItemProblemPt({
      optimizationId: 'windows.explorer.classic-context-menu',
      optimizationName: 'Restaurar menu de contexto clássico no Windows 11',
      status: 'rolled-back',
      reason: 'Verificação pós-aplicação falhou: valor lido difere do esperado.',
      verified: false
    });
    expect(rolledMsg.headline).toBe('Restaurar menu de contexto clássico no Windows 11: desfeita automaticamente.');
    expect(rolledMsg.guidance).toBe('A conferência depois de gravar não encontrou o valor esperado.');
    expect(rolledMsg.headline).not.toContain('rolled-back');

    const failedMsg = formatApplyItemProblemPt({
      optimizationId: 'windows.explorer.classic-context-menu',
      optimizationName: 'Restaurar menu de contexto clássico no Windows 11',
      status: 'failed',
      reason: 'Acesso negado',
      verified: false
    });
    expect(failedMsg.headline).toContain('não foi possível aplicar');
    expect(failedMsg.headline).not.toContain('failed');

    const catalog = [
      { id: 'windows.explorer.classic-context-menu', restart: 'explorer' as const },
      { id: 'other.opt', restart: 'none' as const }
    ];

    const rolledBackReport: ApplyExecutionReport = {
      snapshotId: 'snap-1',
      executedAt: Date.now(),
      items: [
        {
          optimizationId: 'windows.explorer.classic-context-menu',
          optimizationName: 'Menu clássico',
          status: 'rolled-back',
          verified: false
        }
      ],
      summary: { applied: 0, skipped: 0, failed: 0, rolledBack: 1 }
    };
    expect(shouldShowRestartExplorerButton(rolledBackReport, catalog)).toBe(false);

    const appliedReport: ApplyExecutionReport = {
      snapshotId: 'snap-2',
      executedAt: Date.now(),
      items: [
        {
          optimizationId: 'windows.explorer.classic-context-menu',
          optimizationName: 'Menu clássico',
          status: 'applied',
          verified: true
        }
      ],
      summary: { applied: 1, skipped: 0, failed: 0, rolledBack: 0 }
    };
    expect(shouldShowRestartExplorerButton(appliedReport, catalog)).toBe(true);
  });

  it('selo na Revisão da simulação reflete o estado lido do sistema e exibe "unknown" ("Não detectada") quando leitura falha', () => {
    // Item elegível (willApply: true) mas NÃO aplicado no sistema -> deve mostrar 'not-applied', nunca 'applied'
    expect(
      resolveSimulationItemBadgeState({ currentState: 'not-applied', blockedBy: [] })
    ).toBe('not-applied');

    // Leitura indisponível (DETECTION_FAILED) -> 'unknown' ("Não detectada")
    expect(
      resolveSimulationItemBadgeState({ currentState: 'unknown', blockedBy: ['DETECTION_FAILED'] })
    ).toBe('unknown');

    // Sem currentState e sem detecção -> 'unknown' ("Não detectada")
    expect(
      resolveSimulationItemBadgeState({ blockedBy: [] }, undefined)
    ).toBe('unknown');

    // Fallback para detecção quando currentState não veio
    expect(
      resolveSimulationItemBadgeState({ blockedBy: [] }, { state: 'partial' })
    ).toBe('partial');
  });

  it('OptimizationEngine preenche currentState na simulação e technicalDetails ao reverter por falha na verificação', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coreshift-e3-'));
    tempDirs.push(dir);
    const db = new CoreDatabase(path.join(dir, 'test.db'));
    const backup = new BackupService(db);

    // Simula falha de leitura após gravação (forçando rollback)
    const reader: RegistryReader = {
      read: async () => ({ exists: false, type: null, value: null })
    };
    const writer: RegistryWriter = {
      write: async () => ({ ok: true }),
      deleteValue: async () => ({ ok: true }),
      deleteKey: async () => ({ ok: true })
    };

    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reader, { allowApply: true, writer });
    const sim = await engine.simulate(['windows.explorer.classic-context-menu'], TEST_CTX);
    expect(sim.items[0]?.currentState).toBe('not-applied');
    expect(sim.items[0]?.willApply).toBe(true);

    const report = await engine.apply(['windows.explorer.classic-context-menu'], TEST_CTX, backup);
    expect(report.summary).toEqual({ applied: 0, skipped: 0, failed: 0, rolledBack: 1 });
    expect(report.items[0]?.technicalDetails).toBeDefined();
    expect(report.items[0]?.technicalDetails?.keyPath).toContain('InprocServer32 (valor padrão)');
    expect(report.items[0]?.technicalDetails?.expectedValue).toContain('REG_SZ');
    expect(report.items[0]?.technicalDetails?.readValue).toBe('(valor não encontrado)');

    db.close();
  });

  it('auditoria estática: zero plurais com "(s)", "(ões)", "(is)" ou "(ns)" nas telas alvo e IPC register.ts', () => {
    const files = [
      'src/renderer/pages/OptimizationsPage.tsx',
      'src/renderer/pages/HistoryPage.tsx',
      'src/renderer/pages/CleanupPage.tsx',
      'src/renderer/components/deep-clean/DeepCleanSecondaryPanels.tsx',
      'src/renderer/components/deep-clean/DeepCleanPlanReviewPanel.tsx',
      'src/renderer/components/deep-clean/DeepCleanControlsPanel.tsx',
      'src/renderer/components/deep-clean/DeepCleanCandidatesPanel.tsx',
      'src/main/ipc/register.ts'
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      expect(content, `Plural com parênteses encontrado em ${rel}`).not.toMatch(
        /\w+\((?:s|ões|is|ns)\)/
      );
    }
  });
});
