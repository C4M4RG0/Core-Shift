import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoreDatabase } from '@core/storage/database';
import {
  hasChkdskBootScheduleChange,
  interpretChkdskResult,
  validateWindowsVolumeTarget,
  type RawWindowsVolumeInfo
} from '@core/tools/chkdsk-volume';
import {
  SystemMaintenanceService,
  type MaintenanceExecutor
} from '@core/tools/maintenance-service';
import type { SystemInfo } from '@shared/types/system';

const tempDirs: string[] = [];

function makeDb(): CoreDatabase {
  const dir = mkdtempSync(join(tmpdir(), 'coreshift-chkdsk-e3-'));
  tempDirs.push(dir);
  return new CoreDatabase(join(dir, 'test.sqlite'));
}

const fakeSystemInfo = {
  os: { userIsAdmin: true },
  volumes: [
    { letter: 'C:', fileSystem: 'NTFS', sizeBytes: 500_000_000_000, freeBytes: 200_000_000_000 },
    { letter: 'D:', fileSystem: 'NTFS', sizeBytes: 500_000_000_000, freeBytes: 200_000_000_000 },
    { letter: 'E:', fileSystem: 'exFAT', sizeBytes: 1_000_000_000_000, freeBytes: 500_000_000_000 }
  ]
} as unknown as SystemInfo;

function makeService(db: CoreDatabase, executor: MaintenanceExecutor): SystemMaintenanceService {
  return new SystemMaintenanceService(
    { getSystemInfo: async () => fakeSystemInfo },
    { flushDns: async () => ({ ok: true, message: 'OK', executedAt: Date.now() }) },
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

const originalSystemDrive = process.env.SystemDrive;

afterEach(() => {
  if (originalSystemDrive === undefined) delete process.env.SystemDrive;
  else process.env.SystemDrive = originalSystemDrive;

  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('v2.1.2 Etapa 3 — CHKDSK: unidade confirmada, volume vinculado e códigos documentados', () => {
  it.each([
    { label: 'SystemDrive ausente', envVal: undefined, osDrive: 'C:' },
    { label: 'SystemDrive vazio', envVal: '', osDrive: 'C:' },
    { label: 'SystemDrive inválido ("C:\\\\Windows")', envVal: 'C:\\Windows', osDrive: 'C:' },
    { label: 'SystemDrive divergente (env X: vs OS C:)', envVal: 'X:', osDrive: 'C:' }
  ])('bloqueia CHKDSK com zero chamadas quando $label', async ({ envVal, osDrive }) => {
    const db = makeDb();
    if (envVal === undefined) delete process.env.SystemDrive;
    else process.env.SystemDrive = envVal;

    const chkdskCalls: string[] = [];
    const executor: MaintenanceExecutor = {
      async runCommand(binary, args) {
        chkdskCalls.push(`${binary} ${args.join(' ')}`);
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      async getWindowsVolumeInfo(): Promise<RawWindowsVolumeInfo> {
        return {
          osSystemDrive: osDrive,
          volumeId: '\\\\?\\Volume{11111111-1111-1111-1111-111111111111}\\',
          fileSystem: 'NTFS',
          driveType: 3,
          busType: 'NVMe',
          isReadOnly: false,
          error: null
        };
      },
      async readBootExecute() {
        return ['autocheck autochk *'];
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    };

    const svc = makeService(db, executor);
    const env = await svc.getEnvironmentInfo();
    expect(env.systemDriveValid).toBe(false);
    expect(env.systemDriveBlockReason).toBeTruthy();

    await svc.startMaintenance({
      operations: ['chkdsk-scan', 'chkdsk-fix'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true,
      confirmChkdskFix: true
    });
    await svc.waitForIdle();

    expect(chkdskCalls).toHaveLength(0);
    expect(svc.getQueueState().items[0]?.status).toBe('failed');
    db.close();
  });

  it('bloqueia volumes USB, removível, RAW, somente leitura ou sem volumeId', () => {
    const base: RawWindowsVolumeInfo = {
      osSystemDrive: 'C:',
      volumeId: '\\\\?\\Volume{aaaa}\\',
      fileSystem: 'NTFS',
      driveType: 3,
      busType: 'NVMe',
      isReadOnly: false,
      error: null
    };

    expect(validateWindowsVolumeTarget('C:', { ...base, busType: 'USB' }).valid).toBe(false);
    expect(validateWindowsVolumeTarget('C:', { ...base, driveType: 2 }).valid).toBe(false);
    expect(validateWindowsVolumeTarget('C:', { ...base, fileSystem: 'RAW' }).valid).toBe(false);
    expect(validateWindowsVolumeTarget('C:', { ...base, isReadOnly: true }).valid).toBe(false);
    expect(validateWindowsVolumeTarget('C:', { ...base, volumeId: null }).valid).toBe(false);
    expect(validateWindowsVolumeTarget('C:', base).valid).toBe(true);
  });

  it('suporta Windows em D: com disco externo em C:, e Windows em C: com discos externos conectados', async () => {
    const db = makeDb();

    // Caso 1: Windows em D: (com disco externo em C: que não é consultado)
    process.env.SystemDrive = 'D:';
    const callsD: string[] = [];
    const svcD = makeService(db, {
      async runCommand(binary, args) {
        callsD.push(`${binary} ${args.join(' ')}`);
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      async getWindowsVolumeInfo() {
        return {
          osSystemDrive: 'D:',
          volumeId: '\\\\?\\Volume{dddddddd-dddd-dddd-dddd-dddddddddddd}\\',
          fileSystem: 'NTFS',
          driveType: 3,
          busType: 'SATA',
          isReadOnly: false,
          error: null
        };
      },
      async readBootExecute() {
        return ['autocheck autochk *'];
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    });

    const envD = await svcD.getEnvironmentInfo();
    expect(envD.systemDriveValid).toBe(true);
    expect(envD.systemDrive).toBe('D:');
    await svcD.startMaintenance({
      operations: ['chkdsk-scan'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true,
      expectedSystemVolumeId: envD.systemVolumeId ?? undefined
    });
    await svcD.waitForIdle();
    expect(callsD).toEqual(['chkdsk D: /scan']);

    // Caso 2: Windows em C: com discos externos conectados (E: exFAT em fakeSystemInfo)
    process.env.SystemDrive = 'C:';
    const callsC: string[] = [];
    const svcC = makeService(db, {
      async runCommand(binary, args) {
        callsC.push(`${binary} ${args.join(' ')}`);
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      async getWindowsVolumeInfo() {
        return {
          osSystemDrive: 'C:',
          volumeId: '\\\\?\\Volume{cccccccc-cccc-cccc-cccc-cccccccccccc}\\',
          fileSystem: 'NTFS',
          driveType: 3,
          busType: 'NVMe',
          isReadOnly: false,
          error: null
        };
      },
      async readBootExecute() {
        return ['autocheck autochk *'];
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    });

    const envC = await svcC.getEnvironmentInfo();
    expect(envC.systemDriveValid).toBe(true);
    await svcC.startMaintenance({
      operations: ['chkdsk-scan'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true,
      expectedSystemVolumeId: envC.systemVolumeId ?? undefined
    });
    await svcC.waitForIdle();
    expect(callsC).toEqual(['chkdsk C: /scan']);
    db.close();
  });

  it('bloqueia CHKDSK sem executar quando o volume muda entre a revisão e a execução', async () => {
    const db = makeDb();
    process.env.SystemDrive = 'C:';
    let currentVolId = '\\\\?\\Volume{11111111-1111-1111-1111-111111111111}\\';
    const chkdskCalls: string[] = [];

    const svc = makeService(db, {
      async runCommand(binary, args) {
        chkdskCalls.push(`${binary} ${args.join(' ')}`);
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      async getWindowsVolumeInfo() {
        return {
          osSystemDrive: 'C:',
          volumeId: currentVolId,
          fileSystem: 'NTFS',
          driveType: 3,
          busType: 'NVMe',
          isReadOnly: false,
          error: null
        };
      },
      async readBootExecute() {
        return ['autocheck autochk *'];
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    });

    const env = await svc.getEnvironmentInfo();
    expect(env.systemVolumeId).toBe(currentVolId);

    // Simula troca de volume antes da execução
    currentVolId = '\\\\?\\Volume{22222222-2222-2222-2222-222222222222}\\';

    await svc.startMaintenance({
      operations: ['chkdsk-fix'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true,
      confirmChkdskFix: true,
      expectedSystemVolumeId: env.systemVolumeId ?? undefined
    });
    await svc.waitForIdle();

    expect(chkdskCalls).toHaveLength(0);
    expect(svc.getQueueState().items[0]?.status).toBe('failed');
    expect(svc.getQueueState().items[0]?.summary).toMatch(/mudou|nova revisão/i);
    db.close();
  });

  it('interpreta todos os códigos documentados do CHKDSK (0, 1, 2, 3 e outros) com e sem prova em BootExecute e em pt-BR/en-US/vazio', () => {
    // BootExecute diff independente de idioma
    expect(
      hasChkdskBootScheduleChange(['autocheck autochk *'], ['autocheck autochk *', 'autocheck autochk /r \\??\\C:'])
    ).toBe(true);
    expect(hasChkdskBootScheduleChange(['autocheck autochk *'], ['autocheck autochk *'])).toBe(false);
    expect(hasChkdskBootScheduleChange(null, ['autocheck autochk /r \\??\\C:'])).toBe(false);

    // /f com código 0 e saída vazia (sem BootExecute) -> sucesso, SEM afirmar agendamento
    const fix0NoProof = interpretChkdskResult({ mode: 'fix', drive: 'C:', exitCode: 0, bootScheduleProven: false });
    expect(fix0NoProof.status).toBe('success');
    expect(fix0NoProof.summary).toMatch(/Nenhum erro encontrado/i);
    expect(fix0NoProof.summary).toMatch(/Agendamento não confirmado/i);

    // /f com prova em BootExecute (mesmo com saída vazia, pt-BR ou en-US) -> scheduled-reboot
    const fix0Proof = interpretChkdskResult({ mode: 'fix', drive: 'C:', exitCode: 0, bootScheduleProven: true });
    expect(fix0Proof.status).toBe('scheduled-reboot');
    expect(fix0Proof.summary).toMatch(/agendada/i);

    // /f código 1 -> sucesso com correção (NÃO falha!)
    const fix1 = interpretChkdskResult({ mode: 'fix', drive: 'C:', exitCode: 1, bootScheduleProven: false });
    expect(fix1.status).toBe('success');
    expect(fix1.summary).toMatch(/corrigidos/i);

    // /f código 2 -> limpeza feita com /f
    const fix2 = interpretChkdskResult({ mode: 'fix', drive: 'C:', exitCode: 2, bootScheduleProven: false });
    expect(fix2.status).toBe('success');

    // /scan código 2 -> limpeza não feita por falta de /f
    const scan2 = interpretChkdskResult({ mode: 'scan', drive: 'C:', exitCode: 2, bootScheduleProven: false });
    expect(scan2.status).toBe('inconclusive');
    expect(scan2.summary).toMatch(/\/f/);

    // código 3 -> inconclusivo
    const fix3 = interpretChkdskResult({ mode: 'fix', drive: 'C:', exitCode: 3, bootScheduleProven: false });
    expect(fix3.status).toBe('inconclusive');
    expect(fix3.summary).toMatch(/Agendamento não confirmado/i);

    // outro código (ex.: 99) -> falha com código original
    const fix99 = interpretChkdskResult({ mode: 'fix', drive: 'C:', exitCode: 99, bootScheduleProven: false });
    expect(fix99.status).toBe('failed');
    expect(fix99.summary).toContain('99');
  });

  it('na mesma fila: /scan sem erros marca /f como "Não necessário"; /scan com problema ou falha deixa /f em awaiting-decision', async () => {
    const db = makeDb();
    process.env.SystemDrive = 'C:';

    // 1. /scan retorna 0 -> /f não roda e fica "not-needed"
    const callsClean: string[] = [];
    const svcClean = makeService(db, {
      async runCommand(binary, args) {
        callsClean.push(`${binary} ${args.join(' ')}`);
        return { exitCode: 0, stdout: 'Nenhum erro.', stderr: '' };
      },
      async getWindowsVolumeInfo() {
        return {
          osSystemDrive: 'C:',
          volumeId: '\\\\?\\Volume{clean}\\',
          fileSystem: 'NTFS',
          driveType: 3,
          busType: 'NVMe',
          isReadOnly: false,
          error: null
        };
      },
      async readBootExecute() {
        return ['autocheck autochk *'];
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    });

    await svcClean.startMaintenance({
      operations: ['chkdsk-scan', 'chkdsk-fix'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true,
      confirmChkdskFix: true
    });
    await svcClean.waitForIdle();
    expect(callsClean).toEqual(['chkdsk C: /scan']);
    expect(svcClean.getQueueState().items[1]?.status).toBe('not-needed');
    expect(svcClean.getQueueState().items[1]?.summary).toMatch(/Não necessário/i);

    // 2. /scan retorna 3 (inconclusivo) -> /f não roda automaticamente e fica awaiting-decision
    const callsIssue: string[] = [];
    const svcIssue = makeService(db, {
      async runCommand(binary, args) {
        callsIssue.push(`${binary} ${args.join(' ')}`);
        return { exitCode: 3, stdout: 'Erros detectados.', stderr: '' };
      },
      async getWindowsVolumeInfo() {
        return {
          osSystemDrive: 'C:',
          volumeId: '\\\\?\\Volume{issue}\\',
          fileSystem: 'NTFS',
          driveType: 3,
          busType: 'NVMe',
          isReadOnly: false,
          error: null
        };
      },
      async readBootExecute() {
        return ['autocheck autochk *'];
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    });

    await svcIssue.startMaintenance({
      operations: ['chkdsk-scan', 'chkdsk-fix'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true,
      confirmChkdskFix: true
    });
    await svcIssue.waitForIdle();
    expect(callsIssue).toEqual(['chkdsk C: /scan']);
    expect(svcIssue.getQueueState().items[1]?.status).toBe('awaiting-decision');
    db.close();
  });
});
