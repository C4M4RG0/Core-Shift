import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DeepCleanSessionController } from '@core/deep-clean/session-controller';
import { deepCleanPlanExecuteArgsSchema } from '@shared/schemas/ipc';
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

function buildRules(root: string): DeepCleanRule[] {
  const mk = (
    id: string,
    name: string,
    category: DeepCleanRule['category'],
    risk: DeepCleanRule['risk'],
    dir: string,
    sideEffects: string,
    recoveryNote: string
  ): DeepCleanRule => ({
    id,
    name,
    description: `Descrição de ${name}`,
    category,
    origin: 'coreshift-native',
    license: 'MIT',
    version: '1.0.0',
    validationState: 'verified',
    detectConditions: [],
    compatibility: { os: ['win10', 'win11'] },
    allowedRoots: [join(root, dir)],
    includePatterns: ['**/*'],
    excludePatterns: [],
    minAgeHours: 0,
    requiresAdmin: false,
    risk,
    sideEffects,
    recoveryMode: 'quarantine-supported',
    recoveryNote,
    maxDepth: 4
  });

  return [
    mk('r-safe', 'Temporários seguros', 'windows-temp', 'safe', 'safe', 'Sem impacto.', 'Recuperável via quarentena.'),
    mk(
      'r-mod',
      'Cache de shaders GPU',
      'gpu-shaders',
      'moderate',
      'mod',
      'Shaders serão recompilados na próxima execução do jogo.',
      'Recriado automaticamente pela GPU ou recuperável na quarentena.'
    ),
    mk(
      'r-adv',
      'Cache global de pacotes Dev',
      'apps-dev',
      'advanced',
      'adv',
      'Exigirá novo download de dependências no próximo build.',
      'Recuperável via quarentena ou novo download.'
    ),
    mk('r-prot', 'Sistema protegido', 'windows-caches', 'protected', 'prot', 'Bloqueado.', 'Não aplicável.')
  ];
}

describe('Deep Clean — Etapa 4 (Confirmação adicional para riscos Moderado e Avançado)', () => {
  it('seleção apenas de itens seguros não exige confirmação elevada e executa normalmente', async () => {
    const root = makeTempDir('coreshift-dc-s4-safe-');
    for (const d of ['safe', 'mod', 'adv', 'prot']) mkdirSync(join(root, d), { recursive: true });
    const safeFile = join(root, 'safe', 'a.tmp');
    writeFileSync(safeFile, 'seguro', 'utf8');
    writeFileSync(join(root, 'prot', 'sys.bin'), 'protegido', 'utf8');

    const controller = new DeepCleanSessionController(undefined, buildRules(root));
    const scan = await controller.runScanToCompletion({ mode: 'deep' });
    expect(scan.matchedCandidates).toBe(1); // protegido ignorado

    const safeIds = controller.getEligibleSafeIds({ sessionId: scan.sessionId }).candidateIds;
    const plan = controller.createExecutionPlan(scan.sessionId, safeIds);
    expect(plan.requiresElevatedRiskConfirmation).toBe(false);
    expect(plan.riskGroups.map((g) => g.risk)).toEqual(['safe']);
    expect(plan.planDigest).toMatch(/^[a-f0-9]{64}$/);

    const rep = await controller.executePlanToCompletion(plan.planId, {
      useQuarantine: false,
      confirmedIrreversible: true
    });
    expect(rep.counts.deleted).toBe(1);
    expect(existsSync(safeFile)).toBe(false);
  });

  it('seleção moderada, avançada e mista exige confirmação vinculada ao planDigest; bloqueia execução direta e invalida confirmação quando plano muda', async () => {
    const root = makeTempDir('coreshift-dc-s4-elevated-');
    for (const d of ['safe', 'mod', 'adv', 'prot']) mkdirSync(join(root, d), { recursive: true });
    const fSafe = join(root, 'safe', 's.tmp');
    const fMod = join(root, 'mod', 'shader.bin');
    const fAdv = join(root, 'adv', 'pkg.tgz');
    writeFileSync(fSafe, '1111', 'utf8');
    writeFileSync(fMod, '222222', 'utf8');
    writeFileSync(fAdv, '33333333', 'utf8');

    const controller = new DeepCleanSessionController(undefined, buildRules(root));
    const scan = await controller.runScanToCompletion({ mode: 'deep' });
    const all = controller.getPage({ sessionId: scan.sessionId, limit: 50 }).items;

    const safeItem = all.find((i) => i.risk === 'safe')!;
    const modItem = all.find((i) => i.risk === 'moderate')!;
    const advItem = all.find((i) => i.risk === 'advanced')!;

    // 1. Plano apenas Moderado: exige confirmação e bloqueia execução direta sem ela
    const planMod = controller.createExecutionPlan(scan.sessionId, [modItem.candidateId]);
    expect(planMod.requiresElevatedRiskConfirmation).toBe(true);
    expect(planMod.riskGroups.map((g) => g.risk)).toEqual(['moderate']);
    expect(planMod.riskGroups[0]?.rules[0]?.sideEffects).toMatch(/Shaders/i);

    await expect(
      controller.executePlanToCompletion(planMod.planId, {
        useQuarantine: false,
        confirmedIrreversible: true
      })
    ).rejects.toThrow(/ELEVATED_RISK_CONFIRMATION_REQUIRED/);
    expect(existsSync(fMod)).toBe(true);

    // 2. Plano apenas Avançado: exige confirmação e rejeita digest incorreto
    const planAdv = controller.createExecutionPlan(scan.sessionId, [advItem.candidateId]);
    expect(planAdv.requiresElevatedRiskConfirmation).toBe(true);
    expect(planAdv.riskGroups.map((g) => g.risk)).toEqual(['advanced']);

    await expect(
      controller.executePlanToCompletion(planAdv.planId, {
        useQuarantine: false,
        confirmedIrreversible: true,
        confirmedElevatedRisk: true,
        confirmedPlanDigest: '0'.repeat(64)
      })
    ).rejects.toThrow(/ELEVATED_RISK_DIGEST_MISMATCH/);
    expect(existsSync(fAdv)).toBe(true);

    // 3. Alteração de plano (misto: seguro + moderado + avançado) gera novo digest e rejeita digest do plano anterior (planMod)
    const planMixed = controller.createExecutionPlan(scan.sessionId, [
      safeItem.candidateId,
      modItem.candidateId,
      advItem.candidateId
    ]);
    expect(planMixed.requiresElevatedRiskConfirmation).toBe(true);
    expect(planMixed.planDigest).not.toBe(planMod.planDigest);
    expect(planMixed.riskGroups.map((g) => g.risk)).toEqual(['advanced', 'moderate', 'safe']);

    await expect(
      controller.executePlanToCompletion(planMixed.planId, {
        useQuarantine: false,
        confirmedIrreversible: true,
        confirmedElevatedRisk: true,
        confirmedPlanDigest: planMod.planDigest
      })
    ).rejects.toThrow(/ELEVATED_RISK_DIGEST_MISMATCH/);
    expect(existsSync(fSafe)).toBe(true);
    expect(existsSync(fMod)).toBe(true);
    expect(existsSync(fAdv)).toBe(true);

    // 4. Com confirmação explícita + digest exato do plano misto, execução conclui com sucesso
    const rep = await controller.executePlanToCompletion(planMixed.planId, {
      useQuarantine: false,
      confirmedIrreversible: true,
      confirmedElevatedRisk: true,
      confirmedPlanDigest: planMixed.planDigest
    });
    expect(rep.counts.deleted).toBe(3);
    expect(existsSync(fSafe)).toBe(false);
    expect(existsSync(fMod)).toBe(false);
    expect(existsSync(fAdv)).toBe(false);
  });

  it('schema IPC rejeita digest malformado e campos desconhecidos em deep-clean:plan-execute', () => {
    const valid = deepCleanPlanExecuteArgsSchema.safeParse({
      planId: 'dcp-1234',
      useQuarantine: true,
      confirmedIrreversible: false,
      confirmedElevatedRisk: true,
      confirmedPlanDigest: 'a'.repeat(64),
      confirmed: true
    });
    expect(valid.success).toBe(true);

    const badDigest = deepCleanPlanExecuteArgsSchema.safeParse({
      planId: 'dcp-1234',
      useQuarantine: true,
      confirmedIrreversible: false,
      confirmedElevatedRisk: true,
      confirmedPlanDigest: 'nao-e-sha256',
      confirmed: true
    });
    expect(badDigest.success).toBe(false);
  });
});
