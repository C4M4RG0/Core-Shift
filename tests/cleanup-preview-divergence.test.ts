import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { lstat, readdir, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ExecutionFsOps } from '@core/deep-clean/plan-executor';
import { CoreDatabase } from '@core/storage/database';
import { SystemMaintenanceService, type MaintenanceExecutor } from '@core/tools/maintenance-service';
import { CleanupManager } from '@core/windows-mgmt/cleanup-manager';
import type { SystemInfo } from '@shared/types/system';
import { simulatedFixedVolume } from './fixtures/simulated-volume';

const tempRoots: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

const fakeSystemInfo = {
  os: { userIsAdmin: false },
  volumes: [{ letter: 'C:', fileSystem: 'NTFS', sizeBytes: 500_000_000_000, freeBytes: 300_000_000_000 }]
} as unknown as SystemInfo;

const noopMaintExecutor: MaintenanceExecutor = {
  async runCommand() {
    return { exitCode: 0, stdout: 'OK', stderr: '' };
  },
  async createRestorePoint() {
    return { status: 'created', message: 'OK' };
  }
};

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

describe('Etapa 1 — Plano imutável e fim da divergência entre prévia e exclusão', () => {
  it('Limpeza: preserva arquivos além da profundidade da prévia, arquivos criados após varredura e pastas não vazias; remove arquivo elegível e pasta vazia prevista', async () => {
    const root = makeTempDir('coreshift-s1-cleanup-');

    // Nível 0 (na prévia): arquivo elegível
    const rootApproved = join(root, 'approved.tmp');
    writeFileSync(rootApproved, 'aprovado-01', 'utf8');

    // Nível 1 -> Nível 2 (na prévia): pasta que ficará vazia após remover seu único arquivo
    const emptyableDir = join(root, 'emptyable');
    mkdirSync(emptyableDir, { recursive: true });
    const emptyableFile = join(emptyableDir, 'ok.tmp');
    writeFileSync(emptyableFile, 'aprovado-02', 'utf8');

    // Nível 1 -> Nível 2 -> Nível 3 (ALÉM do limite maxDepth=2 da prévia!)
    const deepDir = join(root, 'lvl1', 'lvl2', 'lvl3');
    mkdirSync(deepDir, { recursive: true });
    const beyondPreviewFile = join(deepDir, 'beyond-preview.dat');
    writeFileSync(beyondPreviewFile, 'NAO-ESTAVA-NA-PREVIA', 'utf8');

    // Pasta que receberá um arquivo novo APÓS a varredura
    const postScanDir = join(root, 'post-scan-dir');
    mkdirSync(postScanDir, { recursive: true });
    const prevFile = join(postScanDir, 'old.tmp');
    writeFileSync(prevFile, 'old-file', 'utf8');

    const cm = new CleanupManager(undefined, { 'user-temp': root }, undefined, simulatedFixedVolume);
    const scan = await cm.scan();
    const userTemp = scan.categories.find((c) => c.id === 'user-temp')!;
    expect(userTemp.accessible).toBe(true);
    // Somente os 3 arquivos dentro do limite da prévia (rootApproved, emptyableFile, prevFile)
    expect(userTemp.fileCount).toBe(3);

    const plan = await cm.preparePlan({ scanId: scan.scanId, categories: ['user-temp'] });
    expect(plan.fileCount).toBe(3);

    // Cria arquivos NOVOS após a prévia (na raiz e dentro de pasta prevista)
    const createdAtRoot = join(root, 'created-after-scan.tmp');
    const createdInSubdir = join(postScanDir, 'created-after-scan-inside.tmp');
    writeFileSync(createdAtRoot, 'novo-raiz', 'utf8');
    writeFileSync(createdInSubdir, 'novo-subdir', 'utf8');

    const exec = await cm.executePlan(plan.planId, true);

    // Os 3 arquivos previstos foram removidos
    expect(exec.deletedFiles).toBe(3);
    expect(existsSync(rootApproved)).toBe(false);
    expect(existsSync(emptyableFile)).toBe(false);
    expect(existsSync(prevFile)).toBe(false);

    // A pasta que ficou comprovadamente vazia foi removida
    expect(existsSync(emptyableDir)).toBe(false);
    expect(exec.deletedDirectories).toBe(1);

    // Arquivo além da profundidade da prévia e toda sua cadeia permanecem intactos
    expect(existsSync(beyondPreviewFile)).toBe(true);

    // Arquivos criados depois da varredura e a pasta que os contém permanecem intactos
    expect(existsSync(createdAtRoot)).toBe(true);
    expect(existsSync(createdInSubdir)).toBe(true);
    expect(existsSync(postScanDir)).toBe(true);

    // Reexecução do mesmo plano imutável é rejeitada
    await expect(cm.executePlan(plan.planId, true)).rejects.toThrow(/CLEANUP_PLAN_ALREADY_EXECUTED/);
  });

  it('Limpeza: chamada somente com categorias prepara prévia e exige confirmação sem excluir nada', async () => {
    const root = makeTempDir('coreshift-s1-cat-only-');
    const target = join(root, 'cache.tmp');
    writeFileSync(target, 'conteudo-teste', 'utf8');

    const cm = new CleanupManager(undefined, { 'user-temp': root }, undefined, simulatedFixedVolume);
    const rep = await cm.execute(['user-temp']);

    expect(rep.confirmationRequired).toBe(true);
    expect(rep.deletedFiles).toBe(0);
    expect(rep.pendingPlan?.fileCount).toBe(1);
    expect(existsSync(target)).toBe(true);
  });

  it('Limpeza: ignora arquivo substituído/alterado após a prévia e preserva arquivos atrás de junção/reparse point', async () => {
    const root = makeTempDir('coreshift-s1-reparse-');
    const outside = makeTempDir('coreshift-s1-outside-');
    const outsideFile = join(outside, 'secret.txt');
    writeFileSync(outsideFile, 'protegido-fora', 'utf8');

    const eligibleFile = join(root, 'eligible.tmp');
    writeFileSync(eligibleFile, '12345', 'utf8');

    const modifiedFile = join(root, 'modified.tmp');
    writeFileSync(modifiedFile, 'versao-1', 'utf8');

    // Simula subpasta que se transforma em junção/reparse point (funciona com ou sem privilégio de symlink no sandbox)
    const simulatedJunctionDir = join(root, 'sim-junction');
    mkdirSync(simulatedJunctionDir, { recursive: true });
    const behindJunctionFile = join(simulatedJunctionDir, 'inside.tmp');
    writeFileSync(behindJunctionFile, 'atras-da-juncao', 'utf8');

    // Também tenta junção NTFS real se o ambiente permitir
    const realJunction = join(root, 'real-junction');
    try {
      symlinkSync(outside, realJunction, 'junction');
    } catch {
      // fallback coberto pelo adaptador determinístico abaixo
    }

    let turnIntoReparse = false;
    const simulatedJunctionNorm = resolve(simulatedJunctionDir).toLowerCase();

    const fsOps: ExecutionFsOps = {
      lstat: async (p) => {
        const st = await lstat(p, { bigint: true });
        const normalized = p.replace(/^\\\\\?\\/, '').toLowerCase();
        if (turnIntoReparse && normalized === simulatedJunctionNorm) {
          return {
            ...st,
            isSymbolicLink: () => true,
            isDirectory: () => false,
            isFile: () => false
          };
        }
        return st;
      },
      unlink: (p) => unlink(p),
      readdir: (p) => readdir(p),
      rmdir: (p) => rmdir(p)
    };

    const cm = new CleanupManager(undefined, { 'user-temp': root }, fsOps, simulatedFixedVolume);
    const scan = await cm.scan();
    const plan = await cm.preparePlan({ scanId: scan.scanId, categories: ['user-temp'] });

    // Após a prévia: altera modifiedFile e transforma simulatedJunctionDir em ponto de reanálise
    writeFileSync(modifiedFile, 'versao-2-alterada-apos-previa', 'utf8');
    turnIntoReparse = true;

    const exec = await cm.executePlan(plan.planId, true);

    expect(exec.deletedFiles).toBe(1);
    expect(existsSync(eligibleFile)).toBe(false);
    expect(existsSync(modifiedFile)).toBe(true);
    expect(existsSync(behindJunctionFile)).toBe(true);
    expect(existsSync(outsideFile)).toBe(true);
    expect(exec.skippedFiles).toBeGreaterThanOrEqual(2);
  });

  it('Manutenção: exige plano imutável de prévia para clean-temp e preserva arquivos fora da prévia, novos e atrás de junção', async () => {
    const root = makeTempDir('coreshift-s1-maint-');
    const outside = makeTempDir('coreshift-s1-maint-outside-');
    const outsideFile = join(outside, 'outside.txt');
    writeFileSync(outsideFile, 'fora-da-manutencao', 'utf8');

    const approved = join(root, 'approved-maint.tmp');
    writeFileSync(approved, 'aprovado-manutencao', 'utf8');

    const deepDir = join(root, 'a', 'b', 'c');
    mkdirSync(deepDir, { recursive: true });
    const beyondPreview = join(deepDir, 'deep-keep.tmp');
    writeFileSync(beyondPreview, 'alem-da-previa', 'utf8');

    const junctionPath = join(root, 'link-outside');
    try {
      symlinkSync(outside, junctionPath, 'junction');
    } catch {
      // ambiente sem permissão para criar junção: teste ainda valida profundidade e pós-varredura
    }

    const dbDir = makeTempDir('coreshift-s1-db-');
    const db = new CoreDatabase(join(dbDir, 'test.sqlite'));
    const cm = new CleanupManager(undefined, { 'user-temp': root }, undefined, simulatedFixedVolume);
    const svc = new SystemMaintenanceService(
      { getSystemInfo: async () => fakeSystemInfo },
      { flushDns: async () => ({ ok: true, message: 'OK', executedAt: Date.now() }) },
      cm,
      db,
      noopMaintExecutor
    );

    // 1. Tentativa sem tempPlanId é bloqueada e não remove nada
    await expect(
      svc.startMaintenance({
        operations: ['clean-temp'],
        createRestorePoint: false,
        tempScopes: ['user-temp'],
        confirmed: true,
        confirmTempCleanup: true
      })
    ).rejects.toThrow(/TEMP_PLAN_REQUIRED/);
    expect(existsSync(approved)).toBe(true);

    // 2. Fluxo oficial: prévia -> plano imutável -> confirmação -> execução
    const env = await svc.getEnvironmentInfo();
    const plan = await svc.prepareTempCleanupPlan(['user-temp'], env.tempScanId);
    expect(plan.fileCount).toBe(1);

    // Escopo divergente do plano congelado é bloqueado
    await expect(
      svc.startMaintenance({
        operations: ['clean-temp'],
        createRestorePoint: false,
        tempScopes: ['user-temp', 'windows-temp'],
        tempPlanId: plan.planId,
        confirmed: true,
        confirmTempCleanup: true
      })
    ).rejects.toThrow(/TEMP_PLAN_MISMATCH/);

    // Arquivo criado depois da prévia
    const createdAfter = join(root, 'after-preview-maint.tmp');
    writeFileSync(createdAfter, 'criado-depois', 'utf8');

    await svc.startMaintenance({
      operations: ['clean-temp'],
      createRestorePoint: false,
      tempScopes: ['user-temp'],
      tempPlanId: plan.planId,
      confirmed: true,
      confirmTempCleanup: true
    });
    await svc.waitForIdle();

    const state = svc.getQueueState();
    expect(state.items[0]?.status).toBe('success');
    expect(state.items[0]?.cleanupMetrics?.removedFiles).toBe(1);

    // Aprovado foi removido; fora da prévia, criado após prévia e atrás de junção permanecem intactos
    expect(existsSync(approved)).toBe(false);
    expect(existsSync(beyondPreview)).toBe(true);
    expect(existsSync(createdAfter)).toBe(true);
    expect(existsSync(outsideFile)).toBe(true);

    db.close();
  });
});
