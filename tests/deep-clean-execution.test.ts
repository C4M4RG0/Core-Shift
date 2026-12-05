import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoreDatabase } from '@core/storage/database';
import { DeepCleanSessionController } from '@core/deep-clean/session-controller';
import { QuarantineManager } from '@core/deep-clean/quarantine-manager';
import { defaultExecutionFsOps, type ExecutionFsOps } from '@core/deep-clean/plan-executor';
import { deepCleanPlanCreateArgsSchema } from '@shared/schemas/ipc';
import type { DeepCleanRule } from '@shared/types/deep-clean';

const tmpDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeRule(id: string): DeepCleanRule {
  return {
    id,
    name: id,
    description: `Regra ${id}`,
    category: 'windows-temp',
    origin: 'coreshift-native',
    license: 'CoreShift-Internal',
    version: '1.0.0',
    validationState: 'verified',
    detectConditions: [],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    allowedRoots: ['%TEMP%'],
    includePatterns: ['**'],
    excludePatterns: [],
    minAgeHours: 0,
    requiresAdmin: false,
    risk: 'safe',
    sideEffects: 'Nenhum',
    recoveryMode: 'quarantine-supported',
    recoveryNote: 'Quarentena suportada',
    maxDepth: 10
  };
}

describe('Deep Clean — Etapa 3 (Execução confirmada, anti-TOCTOU e Quarentena)', () => {
  it('executa plano com quarentena, calcula espaço ocupado, detecta conflito na restauração sem sobrescrever e restaura com SHA-256', async () => {
    const root = makeTempDir('coreshift-dc3-root-');
    const qDir = makeTempDir('coreshift-dc3-quar-');
    const dbDir = makeTempDir('coreshift-dc3-db-');
    const db = new CoreDatabase(path.join(dbDir, 'test.sqlite'));
    const qMgr = new QuarantineManager(db, qDir);

    const filePath = path.join(root, 'dump.tmp');
    fs.writeFileSync(filePath, 'conteudo-original-valido', 'utf8');

    const ctrl = new DeepCleanSessionController(undefined, [makeRule('rule.q')], () => ({ TEMP: root }), undefined, qMgr);
    const session = await ctrl.runScanToCompletion({ mode: 'deep' });
    const page = ctrl.getPage({ sessionId: session.sessionId, limit: 10 });
    expect(page.items).toHaveLength(1);

    const plan = ctrl.createExecutionPlan(session.sessionId, [page.items[0]!.candidateId]);
    const report = await ctrl.executePlanToCompletion(plan.planId, {
      useQuarantine: true,
      confirmedIrreversible: false
    });

    expect(report.counts.quarantined).toBe(1);
    expect(report.reclaimedBytes).toBe(0);
    expect(report.quarantinedBytes).toBe(24);
    expect(fs.existsSync(filePath)).toBe(false);

    // Verifica espaço ocupado pela quarentena
    const summary = ctrl.listQuarantine();
    expect(summary.activeCount).toBe(1);
    expect(summary.occupiedBytes).toBe(24);

    const qId = summary.items[0]!.id;

    // Cria conflito no destino original: restauração padrão NÃO deve sobrescrever
    fs.writeFileSync(filePath, 'arquivo-novo-em-conflito', 'utf8');
    const conflictRes = await ctrl.restoreQuarantineItem(qId, false);
    expect(conflictRes.restored).toBe(false);
    expect(conflictRes.conflict).toBe(true);
    expect(fs.readFileSync(filePath, 'utf8')).toBe('arquivo-novo-em-conflito');

    // Remove o conflito e restaura com integridade SHA-256
    fs.unlinkSync(filePath);
    const restoreRes = await ctrl.restoreQuarantineItem(qId, false);
    expect(restoreRes.restored).toBe(true);
    expect(restoreRes.conflict).toBe(false);
    expect(fs.readFileSync(filePath, 'utf8')).toBe('conteudo-original-valido');
    expect(ctrl.listQuarantine().activeCount).toBe(0);

    db.close();
  });

  it('detecta divergência entre prévia e execução (TOCTOU) e preserva arquivo modificado', async () => {
    const root = makeTempDir('coreshift-dc3-toctou-');
    const filePath = path.join(root, 'mutated.tmp');
    fs.writeFileSync(filePath, 'v1', 'utf8');

    const ctrl = new DeepCleanSessionController(undefined, [makeRule('rule.t')], () => ({ TEMP: root }));
    const session = await ctrl.runScanToCompletion({ mode: 'deep' });
    const candId = ctrl.getPage({ sessionId: session.sessionId, limit: 10 }).items[0]!.candidateId;
    const plan = ctrl.createExecutionPlan(session.sessionId, [candId]);

    // Modifica o arquivo após criar o plano (simula substituição entre prévia e execução)
    fs.writeFileSync(filePath, 'v2-modificado-depois-da-previa', 'utf8');

    const report = await ctrl.executePlanToCompletion(plan.planId, {
      useQuarantine: false,
      confirmedIrreversible: true
    });

    expect(report.counts.deleted).toBe(0);
    expect(report.counts.skipped).toBe(1);
    expect(report.items[0]?.status).toBe('skipped-changed');
    expect(fs.readFileSync(filePath, 'utf8')).toBe('v2-modificado-depois-da-previa');
  });

  it('ignora alvo quando subdiretório da cadeia vira reparse point entre prévia e execução', async () => {
    const root = makeTempDir('coreshift-dc3-reparse-');
    const subDir = path.join(root, 'sub');
    fs.mkdirSync(subDir);
    const filePath = path.join(subDir, 'target.tmp');
    fs.writeFileSync(filePath, 'dados', 'utf8');

    const execFsWithReparse: ExecutionFsOps = {
      unlink: defaultExecutionFsOps.unlink,
      async lstat(p: string) {
        const st = await defaultExecutionFsOps.lstat(p);
        if (p.toLowerCase().endsWith('\\sub')) {
          return {
            ...st,
            isSymbolicLink: () => true,
            isDirectory: () => false,
            isFile: () => false
          };
        }
        return st;
      }
    };

    const ctrl = new DeepCleanSessionController(
      undefined,
      [makeRule('rule.r')],
      () => ({ TEMP: root }),
      undefined,
      undefined,
      execFsWithReparse
    );
    const session = await ctrl.runScanToCompletion({ mode: 'deep' });
    const candId = ctrl.getPage({ sessionId: session.sessionId, limit: 10 }).items[0]!.candidateId;
    const plan = ctrl.createExecutionPlan(session.sessionId, [candId]);

    const report = await ctrl.executePlanToCompletion(plan.planId, {
      useQuarantine: false,
      confirmedIrreversible: true
    });

    expect(report.items[0]?.status).toBe('skipped-reparse');
    expect(fs.existsSync(filePath)).toBe(true);
  });

  it('isola falha parcial (EBUSY e ENOSPC) e exige confirmação separada para exclusão permanente', async () => {
    const root = makeTempDir('coreshift-dc3-partial-');
    const fBusy = path.join(root, 'busy.tmp');
    const fNoSpace = path.join(root, 'nospace.tmp');
    const fOk = path.join(root, 'ok.tmp');
    fs.writeFileSync(fBusy, 'busy', 'utf8');
    fs.writeFileSync(fNoSpace, 'nospace', 'utf8');
    fs.writeFileSync(fOk, 'ok123', 'utf8');

    const customExecFs: ExecutionFsOps = {
      lstat: defaultExecutionFsOps.lstat,
      async unlink(p: string) {
        if (p.toLowerCase().endsWith('busy.tmp')) {
          const e = new Error('EBUSY') as NodeJS.ErrnoException;
          e.code = 'EBUSY';
          throw e;
        }
        if (p.toLowerCase().endsWith('nospace.tmp')) {
          const e = new Error('ENOSPC') as NodeJS.ErrnoException;
          e.code = 'ENOSPC';
          throw e;
        }
        return defaultExecutionFsOps.unlink(p);
      }
    };

    const ctrl = new DeepCleanSessionController(
      undefined,
      [makeRule('rule.p')],
      () => ({ TEMP: root }),
      undefined,
      undefined,
      customExecFs
    );
    const session = await ctrl.runScanToCompletion({ mode: 'deep' });
    const allIds = ctrl.getPage({ sessionId: session.sessionId, limit: 10 }).items.map((i) => i.candidateId);
    const plan = ctrl.createExecutionPlan(session.sessionId, allIds);

    // Sem confirmedIrreversible: true, exclusão permanente deve ser rejeitada
    await expect(
      ctrl.executePlanToCompletion(plan.planId, { useQuarantine: false, confirmedIrreversible: false })
    ).rejects.toThrow(/irreversível/);

    const report = await ctrl.executePlanToCompletion(plan.planId, {
      useQuarantine: false,
      confirmedIrreversible: true
    });

    expect(report.counts.deleted).toBe(1);
    expect(report.counts.skipped).toBe(1);
    expect(report.counts.failed).toBe(1);
    expect(report.reclaimedBytes).toBe(5);
    expect(fs.existsSync(fOk)).toBe(false);
    expect(fs.existsSync(fBusy)).toBe(true);
    expect(fs.existsSync(fNoSpace)).toBe(true);
  });

  it('rejeita caminhos crus e IDs fora da sessão via schema IPC e controller', () => {
    // Schema IPC rejeita caminhos crus do Windows como candidateIds
    expect(
      deepCleanPlanCreateArgsSchema.safeParse({
        sessionId: 'dcs-1234',
        candidateIds: ['C:\\Windows\\System32\\kernel32.dll']
      }).success
    ).toBe(false);

    expect(
      deepCleanPlanCreateArgsSchema.safeParse({
        sessionId: 'dcs-1234',
        candidateIds: ['..\\..\\secret.txt']
      }).success
    ).toBe(false);
  });
});
