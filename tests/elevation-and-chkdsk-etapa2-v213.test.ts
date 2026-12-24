import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WindowsOfficialCleanupService } from '@core/deep-clean/windows-official-actions';
import {
  isElevationRequiredError,
  isUacDeniedOrCanceledError
} from '@core/security/elevation-error';
import { CoreDatabase } from '@core/storage/database';
import { interpretChkdskResult, type RawWindowsVolumeInfo } from '@core/tools/chkdsk-volume';
import {
  SystemMaintenanceService,
  type MaintenanceExecutor
} from '@core/tools/maintenance-service';
import { ToolsService } from '@core/tools/tools-service';
import { AppsManager } from '@core/windows-mgmt/apps-manager';
import { AppsUpdaterService } from '@core/windows-mgmt/apps-updater';
import { DebloatRestoreService } from '@core/windows-mgmt/debloat-restore-service';
import {
  classifyDebloatRestoration,
  DebloatSnapshotService
} from '@core/windows-mgmt/debloat-snapshot-service';
import type { WinGetAdapter } from '@core/windows-mgmt/winget-adapter';
import type { DebloatRestoreQueueState } from '@shared/types/debloat-backup';
import type { SystemInfo } from '@shared/types/system';

const tempDirs: string[] = [];

function makeDb(): CoreDatabase {
  const dir = mkdtempSync(join(tmpdir(), 'coreshift-e2-v213-'));
  tempDirs.push(dir);
  return new CoreDatabase(join(dir, 'test.sqlite'));
}

const fakeSystemInfo = {
  os: { userIsAdmin: true },
  volumes: [{ letter: 'C:', fileSystem: 'NTFS', sizeBytes: 500_000_000_000, freeBytes: 200_000_000_000 }]
} as unknown as SystemInfo;

function makeMaintenanceService(db: CoreDatabase, executor: MaintenanceExecutor): SystemMaintenanceService {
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

describe('v2.1.3 Etapa 2 — Falso "Exige execução como Administrador" e CHKDSK /f', () => {
  it('helper compartilhado isElevationRequiredError e isUacDeniedOrCanceledError', () => {
    // Código 0 NUNCA dispara falta de elevação
    expect(isElevationRequiredError(0, 'Versão da Imagem: 10.0.26300.740')).toBe(false);
    expect(isElevationRequiredError(0, 'Error: 740 0x800702e4')).toBe(false);
    expect(isUacDeniedOrCanceledError(0, '1223 740 cancelado')).toBe(false);

    // Código 740 é prova principal
    expect(isElevationRequiredError(740, '')).toBe(true);

    // Código != 0 com erro explícito em PT/EN ou hex é reconhecido
    expect(isElevationRequiredError(1, 'Erro: 740\nPrivilégios elevados necessários')).toBe(true);
    expect(isElevationRequiredError(1, 'Error: 740\nElevated permissions are required')).toBe(true);
    expect(isElevationRequiredError(1, 'Falha 0x2e4')).toBe(true);
    expect(isElevationRequiredError(1, 'Falha 0x800702e4')).toBe(true);

    // Código != 0 com 740 ou 1223 apenas dentro de versão NÃO dispara falso positivo
    expect(isElevationRequiredError(87, 'Versão da Imagem: 10.0.26300.740\nErro: 87')).toBe(false);
    expect(isUacDeniedOrCanceledError(1, 'Build 10.0.12234.740 falhou por hash')).toBe(false);

    // UAC recusado real (1223 ou texto explícito) continua reconhecido
    expect(isUacDeniedOrCanceledError(1223, '')).toBe(true);
    expect(isUacDeniedOrCanceledError(1, 'Erro: 1223 operação cancelada')).toBe(true);
  });

  it('DISM com código 0 e versão terminada em .740 conclui com sucesso e permite execução do SFC', async () => {
    const db = makeDb();
    const called: string[] = [];

    const executor: MaintenanceExecutor = {
      async runCommand(binary, args) {
        called.push(`${binary} ${args.join(' ')}`);
        if (binary === 'dism') {
          return {
            exitCode: 0,
            stdout:
              'Ferramenta de Gerenciamento e Manutenção de Imagens de Implantação\nVersão: 10.0.26300.740\nVersão da Imagem: 10.0.26300.740\nA operação de restauração foi concluída com êxito.',
            stderr: ''
          };
        }
        if (binary === 'sfc') {
          return {
            exitCode: 0,
            stdout: 'A Proteção de Recursos do Windows não encontrou nenhuma violação de integridade.',
            stderr: ''
          };
        }
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    };

    const svc = makeMaintenanceService(db, executor);
    await svc.startMaintenance({
      operations: ['dism-restore', 'sfc-scan'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svc.waitForIdle();

    const items = svc.getQueueState().items;
    expect(items[0]?.id).toBe('dism-restore');
    expect(items[0]?.status).toBe('success');
    expect(items[0]?.error).toBeNull();
    expect(items[1]?.id).toBe('sfc-scan');
    expect(items[1]?.status).toBe('success');
    expect(called.some((c) => c.startsWith('sfc'))).toBe(true);
    db.close();
  });

  it('reconhece código 740 e erros reais em PT/EN com código diferente de 0, mas nunca com código 0 ou número de versão', async () => {
    const db = makeDb();

    const svc740 = makeMaintenanceService(db, {
      async runCommand() {
        return { exitCode: 740, stdout: '', stderr: '' };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    });
    await svc740.startMaintenance({
      operations: ['dism-restore'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svc740.waitForIdle();
    expect(svc740.getQueueState().items[0]?.status).toBe('failed');
    expect(svc740.getQueueState().items[0]?.error).toMatch(/Administrador/i);

    for (const msg of ['Erro: 740\nPrivilégios elevados necessários', 'Error: 740\nElevated permissions are required', 'Falha 0x800702e4']) {
      const svcMsg = makeMaintenanceService(db, {
        async runCommand() {
          return { exitCode: 1, stdout: msg, stderr: '' };
        },
        async createRestorePoint() {
          return { status: 'created', message: 'OK' };
        }
      });
      await svcMsg.startMaintenance({
        operations: ['dism-restore'],
        createRestorePoint: false,
        tempScopes: [],
        confirmed: true
      });
      await svcMsg.waitForIdle();
      expect(svcMsg.getQueueState().items[0]?.error, `caso: ${msg}`).toMatch(/Administrador/i);
    }

    const svcBuildFail = makeMaintenanceService(db, {
      async runCommand() {
        return {
          exitCode: 87,
          stdout: 'Versão da Imagem: 10.0.26300.740\nErro: 87 parâmetro incorreto',
          stderr: ''
        };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    });
    await svcBuildFail.startMaintenance({
      operations: ['dism-restore'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svcBuildFail.waitForIdle();
    expect(svcBuildFail.getQueueState().items[0]?.status).toBe('failed');
    expect(svcBuildFail.getQueueState().items[0]?.error).not.toMatch(/Administrador/i);
    db.close();
  });

  it('limpeza oficial (DISM /StartComponentCleanup) e Ferramentas (ToolsService) usam o helper sem falso positivo em .740', async () => {
    const okSvc = new WindowsOfficialCleanupService(undefined, async () => ({
      exitCode: 0,
      stdout: 'Versão da Imagem: 10.0.26300.740\nConcluído com êxito.',
      stderr: ''
    }));
    const okRes = await okSvc.runAction('dism-component-cleanup', true);
    expect(okRes.ok).toBe(true);
    expect(okRes.requiresAdmin).toBe(false);

    const errSvc = new WindowsOfficialCleanupService(undefined, async () => ({
      exitCode: 740,
      stdout: 'Erro: 740',
      stderr: ''
    }));
    const errRes = await errSvc.runAction('dism-component-cleanup', true);
    expect(errRes.ok).toBe(false);
    expect(errRes.requiresAdmin).toBe(true);

    const toolsOk = new ToolsService(undefined, async () => ({
      exitCode: 0,
      stdout: 'Versão da Imagem: 10.0.26300.740\nNenhuma corrupção detectada.',
      stderr: ''
    }));
    const tOk = await toolsOk.runIntegrityCheck('dism-check');
    expect(tOk.ok).toBe(true);
    expect(tOk.requiresAdmin).toBe(false);

    const toolsErr = new ToolsService(undefined, async () => ({
      exitCode: 1,
      stdout: 'Error: 740',
      stderr: ''
    }));
    const tErr = await toolsErr.runIntegrityCheck('dism-check');
    expect(tErr.ok).toBe(false);
    expect(tErr.requiresAdmin).toBe(true);
  });

  it('AppsManager e DebloatRestoreService não confundem versão .740 com falta de elevação', async () => {
    const appsMgr = new AppsManager(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      async () => ({
        exitCode: 87,
        stdout: 'Versão da Imagem: 10.0.26300.740\nErro: 87',
        stderr: ''
      })
    );
    await expect(
      appsMgr.removeElevatedDebloatItem('optional-feature', 'Recall', 'Recall')
    ).rejects.toThrow(/87/);
    await expect(
      appsMgr.removeElevatedDebloatItem('optional-feature', 'Recall', 'Recall')
    ).rejects.not.toThrow(/Administrador/i);

    const db = makeDb();
    const snapshots = new DebloatSnapshotService(db);
    const recipe = classifyDebloatRestoration({
      scope: 'optional-feature',
      systemIdentifier: 'Recall',
      installLocation: null,
      isProvisionedOrOtherUser: false,
      payloadPresentOnDisk: true,
      msStoreId: null,
      reinstallGuide: null
    });
    const snap = snapshots.createSnapshot('Teste E2', 'elevated', [
      {
        id: 'optional-feature:Recall',
        scope: 'optional-feature',
        systemIdentifier: 'Recall',
        targetId: 'Recall',
        displayName: 'Recall',
        publisher: 'Microsoft',
        version: '1.0',
        stateBefore: 'Enabled',
        packageFullName: null,
        packageFamilyName: null,
        installLocation: null,
        isProvisionedOrOtherUser: false,
        featureState: 'Enabled',
        payloadPresentOnDisk: true,
        capabilityState: null,
        restorationClass: recipe.restorationClass,
        restorationRecipe: recipe,
        restoredAt: null,
        restoreNote: null
      }
    ]);
    const restoreSvc = new DebloatRestoreService(
      snapshots,
      async () => ({ present: false, detail: 'Desativado' }),
      undefined,
      async () => ({
        exitCode: 87,
        stdout: 'Versão da Imagem: 10.0.26300.740\nErro: 87',
        stderr: ''
      })
    );
    const finalState = await new Promise<DebloatRestoreQueueState>((resolveDone) => {
      restoreSvc.startRestore({ snapshotId: snap.id, confirmed: true }, (st) => resolveDone(st));
    });
    const rItem = finalState.items[0];
    expect(rItem?.status).toBe('failed');
    expect(rItem?.message).not.toMatch(/Administrador/i);
    db.close();
  });

  it('AppsUpdaterService não dispara falso UAC recusado em números de versão com 1223 ou 740, mas mantém detecção real de UAC recusado', async () => {
    const db = makeDb();
    const makeAdapter = (exitCode: number, stdout: string, stderr = ''): WinGetAdapter => ({
      checkAvailability: async () => ({ available: true, version: '1.9.0' }),
      checkPackageAvailable: async () => ({ state: 'available', version: '2.0.0' }),
      listUpgrades: async () => ({
        status: 'ok',
        items: [
          {
            name: 'Demo',
            wingetId: 'Demo.App',
            installedVersion: '1.0.0',
            availableVersion: '2.0.0',
            source: 'winget',
            idTruncated: false,
            pinned: false
          }
        ]
      }),
      isPackageInstalled: async () => ({ state: 'installed', version: '1.0.0' }),
      installPackage: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
      upgradePackage: async () => ({ exitCode, stdout, stderr })
    });

    const svcFalse = new AppsUpdaterService(
      db,
      undefined,
      makeAdapter(1, 'Installer build 10.0.12234.740 failed with hash mismatch')
    );
    const scan1 = await svcFalse.scanUpgrades();
    await svcFalse.startQueue([scan1.items[0]!.offerToken], true);
    await svcFalse.waitForIdle();
    expect(svcFalse.getQueueState().items[0]?.message).not.toMatch(/UAC|elevação/i);

    const svcUac = new AppsUpdaterService(db, undefined, makeAdapter(1223, '', ''));
    const scan2 = await svcUac.scanUpgrades();
    await svcUac.startQueue([scan2.items[0]!.offerToken], true);
    await svcUac.waitForIdle();
    expect(svcUac.getQueueState().items[0]?.message).toMatch(/UAC|elevação|cancelada/i);
    db.close();
  });

  it('CHKDSK /f sem prova de agendamento informa "Agendamento não confirmado" e retorna comando manual com a unidade confirmada', async () => {
    const parsed = interpretChkdskResult({
      mode: 'fix',
      drive: 'C:',
      exitCode: 3,
      bootScheduleProven: false
    });
    expect(parsed.summary).toMatch(/Agendamento não confirmado/i);
    expect(parsed.scheduleUnconfirmed).toBe(true);
    expect(parsed.manualCommand).toBe('chkdsk C: /f');

    const db = makeDb();
    process.env.SystemDrive = 'C:';
    const svc = makeMaintenanceService(db, {
      async runCommand() {
        return { exitCode: 3, stdout: 'Não é possível bloquear a unidade atual.', stderr: '' };
      },
      async getWindowsVolumeInfo(): Promise<RawWindowsVolumeInfo> {
        return {
          osSystemDrive: 'C:',
          volumeId: '\\\\?\\Volume{22222222-2222-2222-2222-222222222222}\\',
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

    await svc.startMaintenance({
      operations: ['chkdsk-fix'],
      createRestorePoint: false,
      tempScopes: [],
      expectedSystemVolumeId: '\\\\?\\Volume{22222222-2222-2222-2222-222222222222}\\',
      confirmed: true,
      confirmChkdskFix: true
    });
    await svc.waitForIdle();

    const fixItem = svc.getQueueState().items[0];
    expect(fixItem?.scheduleUnconfirmed).toBe(true);
    expect(fixItem?.manualCommand).toBe('chkdsk C: /f');
    expect(fixItem?.summary).toMatch(/Agendamento não confirmado/i);
    db.close();
  });

  it('SystemMaintenanceTab não exibe sobra de C: quando a unidade não está confirmada e mantém /f desabilitado', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/renderer/components/SystemMaintenanceTab.tsx'), 'utf8');
    expect(src).not.toContain("env?.systemDrive ?? 'C:'");
    expect(src).toContain('unidade não confirmada');
    expect(src).toContain('Agendamento não confirmado');
    expect(src).toContain('Copiar comando');
    expect(src).toContain('chkdskFixBlocked');
  });
});
