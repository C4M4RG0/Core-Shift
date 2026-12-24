import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoreDatabase, LATEST_SCHEMA_VERSION } from '@core/storage/database';
import {
  CleanupManager,
  validateCleanupRootPath,
  type TempVolumeResolver
} from '@core/windows-mgmt/cleanup-manager';
import {
  SystemMaintenanceService,
  type MaintenanceExecutor
} from '@core/tools/maintenance-service';
import type { SystemInfo } from '@shared/types/system';
import {
  DEFAULT_VERIFY_REPAIR_PRESET,
  SystemMaintenanceTab
} from '../src/renderer/components/SystemMaintenanceTab';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeDb(): { db: CoreDatabase; dbPath: string } {
  const dir = makeTempDir('coreshift-e4-db-');
  const dbPath = join(dir, 'test.sqlite');
  return { db: new CoreDatabase(dbPath), dbPath };
}

const fakeSystemInfo = {
  os: { userIsAdmin: true },
  volumes: [{ letter: 'C:', fileSystem: 'NTFS', sizeBytes: 500_000_000_000, freeBytes: 200_000_000_000 }]
} as unknown as SystemInfo;

function makeService(db: CoreDatabase, executor: MaintenanceExecutor): SystemMaintenanceService {
  return new SystemMaintenanceService(
    { getSystemInfo: async () => fakeSystemInfo },
    { flushDns: async () => ({ ok: true, message: 'Cache DNS limpo.', executedAt: Date.now() }) },
    {
      scan: async () => ({
        scanId: 's1',
        scannedAt: Date.now(),
        categories: [],
        totalReclaimableBytes: 0,
        totalFiles: 0
      }),
      preparePlan: async () => ({
        planId: 'p1',
        scanId: 's1',
        createdAt: Date.now(),
        categories: [],
        fileCount: 0,
        directoryCount: 0,
        totalBytes: 0,
        sampleFiles: [],
        requiresConfirmation: true
      }),
      getPlanPreview: () => null,
      executePlan: async () => ({
        planId: 'p1',
        executedAt: Date.now(),
        reclaimedBytes: 0,
        deletedFiles: 0,
        skippedFiles: 0,
        errors: []
      })
    },
    db,
    executor
  );
}

const origTemp = process.env.TEMP;

afterEach(() => {
  if (origTemp === undefined) delete process.env.TEMP;
  else process.env.TEMP = origTemp;

  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('v2.1.2 Etapa 4 — Seleção padrão, validação de TEMP e histórico antes/depois', () => {
  it('preset "Selecionar verificação e reparo" inclui DISM, SFC, CHKDSK /scan e DNS, sem /f e sem limpeza', () => {
    expect(DEFAULT_VERIFY_REPAIR_PRESET).toEqual([
      'dism-restore',
      'sfc-scan',
      'chkdsk-scan',
      'flush-dns'
    ]);
    expect(DEFAULT_VERIFY_REPAIR_PRESET).not.toContain('chkdsk-fix');
    expect(DEFAULT_VERIFY_REPAIR_PRESET).not.toContain('clean-temp');

    const html = renderToStaticMarkup(
      React.createElement(SystemMaintenanceTab, {
        initialReviewOps: [...DEFAULT_VERIFY_REPAIR_PRESET]
      })
    );
    expect(html).toContain('Selecionar verificação e reparo');
    expect(html).not.toContain('Selecionar manutenção completa');
    expect(html).toContain('Altera o sistema');
    expect(html).toContain('Somente diagnóstico');
    expect(html).toContain('Pode exigir reinicialização');
  });

  it('bloqueia TEMP em rede (UNC), na raiz de volume e em disco externo/removível, e bloqueia se TEMP mudar após a revisão', async () => {
    // 1. UNC / rede
    expect(validateCleanupRootPath('\\\\servidor\\temp', null).allowed).toBe(false);
    // 2. Raiz de volume
    expect(validateCleanupRootPath('D:\\', { driveType: 3, busType: 'SATA' }).allowed).toBe(false);
    expect(validateCleanupRootPath('C:\\', { driveType: 3, busType: 'NVMe' }).allowed).toBe(false);
    // 3. Disco externo/USB ou removível
    expect(validateCleanupRootPath('E:\\Temp', { driveType: 2, busType: 'USB' }).allowed).toBe(false);
    expect(validateCleanupRootPath('E:\\Temp', { driveType: 3, busType: 'USB' }).allowed).toBe(false);
    expect(validateCleanupRootPath('Z:\\Temp', { driveType: 4, busType: null }).allowed).toBe(false);
    // 4. Outro disco interno fixo é permitido e sinalizado
    const secondaryInternal = validateCleanupRootPath('D:\\Temp', { driveType: 3, busType: 'SATA' }, 'C:');
    expect(secondaryInternal.allowed).toBe(true);
    expect(secondaryInternal.drive).toBe('D:');
    expect(secondaryInternal.isSecondaryInternalDrive).toBe(true);

    // 5. Troca de TEMP depois da revisão bloqueia exclusão (0 arquivos apagados)
    const dirA = makeTempDir('coreshift-temp-a-');
    const dirB = makeTempDir('coreshift-temp-b-');
    const fileA = join(dirA, 'a.tmp');
    writeFileSync(fileA, 'keep-me', 'utf8');

    const fixedResolver: TempVolumeResolver = async () => ({ driveType: 3, busType: 'NVMe' });
    process.env.TEMP = dirA;
    const manager = new CleanupManager(undefined, undefined, undefined, fixedResolver);
    const scan = await manager.scan();
    const plan = await manager.preparePlan({ scanId: scan.scanId, categories: ['user-temp'] });
    expect(plan.fileCount).toBe(1);

    // Altera TEMP após a revisão
    process.env.TEMP = dirB;
    await expect(manager.executePlan(plan.planId, true)).rejects.toThrow(/alterad|mudou|TEMP/i);
    expect(existsSync(fileA)).toBe(true);
  });

  it('falha no banco ANTES bloqueia operação que altera o sistema; falha DEPOIS avisa sem repetir; app encerrado no meio vira "Resultado desconhecido"', async () => {
    const { db, dbPath } = makeDb();
    expect(db.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(12);

    // 1. Falha do banco ANTES de executar DISM -> DISM não executa (0 chamadas)
    let dismCalls = 0;
    const exec1: MaintenanceExecutor = {
      async runCommand() {
        dismCalls += 1;
        return { exitCode: 0, stdout: 'OK', stderr: '' };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    };
    const spyStartFail = vi.spyOn(db, 'recordMaintenanceRunStart').mockImplementationOnce(() => {
      throw new Error('SQLITE_FULL: disco cheio');
    });
    const svc1 = makeService(db, exec1);
    await svc1.startMaintenance({
      operations: ['dism-restore'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svc1.waitForIdle();
    spyStartFail.mockRestore();

    expect(dismCalls).toBe(0);
    expect(svc1.getQueueState().items[0]?.status).toBe('failed');
    expect(svc1.getQueueState().items[0]?.error).toMatch(/histórico|bloqueada/i);

    // 2. Falha do banco DEPOIS de executar SFC -> avisa e NÃO repete (1 chamada apenas)
    let sfcCalls = 0;
    const exec2: MaintenanceExecutor = {
      async runCommand() {
        sfcCalls += 1;
        return {
          exitCode: 0,
          stdout: 'A Proteção de Recursos do Windows não encontrou nenhuma violação de integridade.',
          stderr: ''
        };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    };
    const spyFinishFail = vi.spyOn(db, 'updateMaintenanceRunFinish').mockImplementationOnce(() => {
      throw new Error('SQLITE_BUSY');
    });
    const svc2 = makeService(db, exec2);
    await svc2.startMaintenance({
      operations: ['sfc-scan'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svc2.waitForIdle();
    spyFinishFail.mockRestore();

    expect(sfcCalls).toBe(1);
    expect(svc2.getQueueState().items[0]?.status).toBe('success');
    expect(svc2.getQueueState().items[0]?.historyWarning).toMatch(/histórico/i);

    // 3. Simula app encerrado no meio (registro deixado como 'started') -> ao reabrir vira 'unknown-result' e nunca reexecuta
    db.recordMaintenanceRunStart({
      id: 'maint-interrupted-1',
      runId: 'run-crashed',
      opId: 'dism-restore',
      title: 'Reparar imagem do Windows (DISM /RestoreHealth)',
      command: 'DISM /Online /Cleanup-Image /RestoreHealth',
      targetDrive: 'C:',
      volumeIdShort: 'vol-12345678',
      isAdmin: true,
      startedAt: Date.now() - 60_000
    });
    db.close();

    // Reabre o mesmo banco (migração idempotente preservando registros)
    const dbReopened = new CoreDatabase(dbPath);
    expect(dbReopened.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    let reopenedCalls = 0;
    const svcReopened = makeService(dbReopened, {
      async runCommand() {
        reopenedCalls += 1;
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    });

    const runs = dbReopened.listMaintenanceRuns(20);
    const interrupted = runs.find((r) => r.id === 'maint-interrupted-1');
    expect(interrupted?.status).toBe('unknown-result');
    expect(interrupted?.summary).toMatch(/Resultado desconhecido/i);
    expect(reopenedCalls).toBe(0);
    expect(svcReopened.getQueueState().running).toBe(false);

    // Relatório exportado não vaza nome de usuário nem GUID completo de volume
    const exported = svc2.exportLogText();
    expect(exported).not.toMatch(/\\Users\\(?!\[USUARIO\])/i);
    dbReopened.close();
  });
});
