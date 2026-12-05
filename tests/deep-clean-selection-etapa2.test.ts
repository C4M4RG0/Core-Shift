import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DeepCleanSessionController } from '@core/deep-clean/session-controller';
import type { DeepCleanRule } from '@shared/types/deep-clean';

const tempRoots: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

function buildFixtureRules(root: string): DeepCleanRule[] {
  const mkRule = (
    id: string,
    category: DeepCleanRule['category'],
    risk: DeepCleanRule['risk'],
    relDir: string
  ): DeepCleanRule => ({
    id,
    name: `Regra ${id}`,
    description: `Descrição ${id}`,
    category,
    origin: 'coreshift-native',
    license: 'MIT',
    version: '1.0.0',
    validationState: 'verified',
    detectConditions: [],
    compatibility: { os: ['win10', 'win11'] },
    allowedRoots: [join(root, relDir)],
    includePatterns: ['**/*'],
    excludePatterns: [],
    minAgeHours: 0,
    requiresAdmin: false,
    risk,
    sideEffects: 'Nenhum efeito colateral crítico.',
    recoveryMode: 'quarantine-supported',
    recoveryNote: 'Recuperável pela quarentena.',
    maxDepth: 4
  });

  return [
    mkRule('rule-safe-temp', 'windows-temp', 'safe', 'temp-safe'),
    mkRule('rule-safe-browser', 'browsers', 'safe', 'browser-safe'),
    mkRule('rule-mod-gpu', 'gpu-shaders', 'moderate', 'gpu-mod'),
    mkRule('rule-adv-dev', 'apps-dev', 'advanced', 'dev-adv'),
    mkRule('rule-prot-sys', 'windows-caches', 'protected', 'sys-prot')
  ];
}

describe('Deep Clean — Etapa 2 (Seleção em massa, Categorias multi-seleção e preservação por ID)', () => {
  it('seleção em massa inclui somente itens seguros e elegíveis; moderados/avançados ficam disponíveis apenas para seleção explícita e protegidos ficam de fora', async () => {
    const root = makeTempDir('coreshift-dc-s2-');
    const dirs = ['temp-safe', 'browser-safe', 'gpu-mod', 'dev-adv', 'sys-prot'];
    for (const d of dirs) mkdirSync(join(root, d), { recursive: true });

    writeFileSync(join(root, 'temp-safe', 't1.tmp'), 'aaaa', 'utf8');
    writeFileSync(join(root, 'temp-safe', 't2.tmp'), 'bbbbbb', 'utf8');
    writeFileSync(join(root, 'browser-safe', 'c1.cache'), 'cccccccc', 'utf8');
    writeFileSync(join(root, 'gpu-mod', 'shader.bin'), 'dddddddddd', 'utf8');
    writeFileSync(join(root, 'dev-adv', 'pkg.tgz'), 'eeeeeeeeeeee', 'utf8');
    writeFileSync(join(root, 'sys-prot', 'kernel.dat'), 'protegido', 'utf8');

    const controller = new DeepCleanSessionController(undefined, buildFixtureRules(root));

    const session = await controller.runScanToCompletion({ mode: 'deep' });
    // Regra protegida é excluída do conjunto executável (restam 5 candidatos)
    expect(session.matchedCandidates).toBe(5);

    // 1. Selecionar todos elegíveis -> somente os 3 itens seguros (t1, t2, c1)
    const allSafe = controller.getEligibleSafeIds({ sessionId: session.sessionId });
    expect(allSafe.totalCount).toBe(3);
    expect(allSafe.totalEstimatedReclaimableBytes).toBe(4 + 6 + 8);

    // 2. Ação separada por categoria -> somente seguros daquela categoria
    const browserSafe = controller.getEligibleSafeIds({
      sessionId: session.sessionId,
      categories: ['browsers']
    });
    expect(browserSafe.totalCount).toBe(1);
    expect(browserSafe.totalEstimatedReclaimableBytes).toBe(8);

    // Categoria sem itens seguros retorna 0 na seleção em massa
    const gpuSafe = controller.getEligibleSafeIds({
      sessionId: session.sessionId,
      categories: ['gpu-shaders']
    });
    expect(gpuSafe.totalCount).toBe(0);

    // 3. Seleção explícita de moderado + avançado é permitida no plano
    const allPage = controller.getPage({ sessionId: session.sessionId, offset: 0, limit: 50 });
    const modItem = allPage.items.find((i) => i.risk === 'moderate')!;
    const advItem = allPage.items.find((i) => i.risk === 'advanced')!;
    expect(modItem).toBeTruthy();
    expect(advItem).toBeTruthy();

    const explicitIds = [...allSafe.candidateIds, modItem.candidateId, advItem.candidateId];
    const plan = controller.createExecutionPlan(session.sessionId, explicitIds);
    expect(plan.itemCount).toBe(5);
  });

  it('filtros de múltiplas categorias, paginação e revisão final preservam seleção por ID estável e sinalizam selecionados ocultos', async () => {
    const root = makeTempDir('coreshift-dc-s2-filter-');
    for (const d of ['temp-safe', 'browser-safe', 'gpu-mod', 'dev-adv', 'sys-prot']) {
      mkdirSync(join(root, d), { recursive: true });
    }

    for (let i = 0; i < 6; i++) {
      writeFileSync(join(root, 'temp-safe', `temp-${i}.tmp`), '12345', 'utf8');
    }
    writeFileSync(join(root, 'browser-safe', 'br-1.cache'), '1234567890', 'utf8');
    writeFileSync(join(root, 'gpu-mod', 'sh-1.bin'), '1234567', 'utf8');

    const controller = new DeepCleanSessionController(undefined, buildFixtureRules(root));

    const session = await controller.runScanToCompletion({ mode: 'deep' });

    // Paginação (limit=3) preserva IDs estáveis entre páginas
    const page1 = controller.getPage({ sessionId: session.sessionId, offset: 0, limit: 3 });
    const page2 = controller.getPage({ sessionId: session.sessionId, offset: 3, limit: 3 });
    expect(page1.items.length).toBe(3);
    expect(page2.items.length).toBe(3);

    // Filtro múltiplo de categorias: browsers + gpu-shaders
    const multiCat = controller.getPage({
      sessionId: session.sessionId,
      categories: ['browsers', 'gpu-shaders'],
      offset: 0,
      limit: 50
    });
    expect(multiCat.total).toBe(2);
    expect(new Set(multiCat.items.map((i) => i.category))).toEqual(new Set(['browsers', 'gpu-shaders']));

    // Seleciona todos os seguros (6 temp + 1 browser = 7) e aplica filtro somente para 'browsers'
    const allSafe = controller.getEligibleSafeIds({ sessionId: session.sessionId });
    expect(allSafe.totalCount).toBe(7);

    const summaryFiltered = controller.summarizeSelection({
      sessionId: session.sessionId,
      candidateIds: allSafe.candidateIds,
      visibleCategories: ['browsers']
    });
    expect(summaryFiltered.selectedCount).toBe(7);
    expect(summaryFiltered.visibleSelectedCount).toBe(1);
    expect(summaryFiltered.hiddenSelectedCount).toBe(6);
    expect(summaryFiltered.selectedEstimatedReclaimableBytes).toBe(6 * 5 + 10);

    // Revisão final (createExecutionPlan) mostra TODOS os 7 selecionados, inclusive os 6 ocultos
    const plan = controller.createExecutionPlan(session.sessionId, allSafe.candidateIds);
    expect(plan.itemCount).toBe(7);
    expect(plan.items.length).toBe(7);
  });

  it('nova varredura invalida os IDs da seleção anterior', async () => {
    const root = makeTempDir('coreshift-dc-s2-rescan-');
    for (const d of ['temp-safe', 'browser-safe', 'gpu-mod', 'dev-adv', 'sys-prot']) {
      mkdirSync(join(root, d), { recursive: true });
    }
    writeFileSync(join(root, 'temp-safe', 'only.tmp'), 'abcdef', 'utf8');

    const controller = new DeepCleanSessionController(undefined, buildFixtureRules(root));

    const scan1 = await controller.runScanToCompletion({ mode: 'quick' });
    const safe1 = controller.getEligibleSafeIds({ sessionId: scan1.sessionId });
    expect(safe1.totalCount).toBe(1);

    const scan2 = await controller.runScanToCompletion({ mode: 'quick' });
    expect(scan2.sessionId).not.toBe(scan1.sessionId);

    // IDs da varredura anterior não são aceitos na nova sessão
    const summaryStale = controller.summarizeSelection({
      sessionId: scan2.sessionId,
      candidateIds: safe1.candidateIds
    });
    expect(summaryStale.selectedCount).toBe(0);

    expect(() => controller.createExecutionPlan(scan2.sessionId, safe1.candidateIds)).toThrow(
      /Candidato não encontrado/
    );
  });
});
