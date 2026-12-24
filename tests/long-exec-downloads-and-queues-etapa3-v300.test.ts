import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import { runBinary, runLongBinary, type ExecOptions, type LongExecSpawnFn } from '@core/security/exec';
import { CoreDatabase } from '@core/storage/database';
import {
  DriversCenterService,
  type DriversCenterAdapters
} from '@core/drivers-center/drivers-center-service';
import {
  SystemMaintenanceService,
  type MaintenanceExecutor
} from '@core/tools/maintenance-service';
import { AppsUpdaterService } from '@core/windows-mgmt/apps-updater';
import { EssentialsInstallerService } from '@core/windows-mgmt/essentials-installer';
import { parseWinGetListOutput, type WinGetAdapter } from '@core/windows-mgmt/winget-adapter';
import type { SystemInfo } from '@shared/types/system';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function createFakeChild(): { child: ChildProcess; stdout: PassThrough; stderr: PassThrough } {
  const ee = new EventEmitter() as ChildProcess;
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  Object.assign(ee, {
    stdout,
    stderr,
    stdin: null,
    pid: 9999,
    killed: false,
    kill: vi.fn(() => {
      (ee as { killed: boolean }).killed = true;
      return true;
    })
  });
  return { child: ee, stdout, stderr };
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

afterEach(() => {
  vi.useRealTimers();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('v3.0.0 Etapa 3 — Comandos longos, downloads seguros, filas sem travar e códigos de saída', () => {
  it('runBinary recusa timeoutMs > 120s em vez de reduzir em silêncio, e runLongBinary aceita pnputil por > 2 min sem encerrar', async () => {
    await expect(
      runBinary('dism', ['/Online', '/Cleanup-Image', '/CheckHealth'], {
        timeoutMs: 300000,
        execFileFn: vi.fn() as unknown as ExecOptions['execFileFn']
      })
    ).rejects.toThrow(/TIMEOUT_EXCEEDS_MAX|120/i);

    vi.useFakeTimers();
    const fake = createFakeChild();
    const spawnFn: LongExecSpawnFn = () => fake.child;
    let slowFired = false;

    const p = runLongBinary('pnputil', ['/add-driver', 'C:\\demo.inf', '/install'], {
      spawnFn,
      expectedDurationMs: 120_000,
      onSlow: () => {
        slowFired = true;
      }
    });

    await vi.advanceTimersByTimeAsync(180_000);
    expect(slowFired).toBe(true);
    expect(fake.child.kill).not.toHaveBeenCalled();

    fake.stdout.write('Driver package added successfully.');
    fake.stdout.end();
    fake.stderr.end();
    fake.child.emit('close', 0, null);

    const res = await p;
    expect(res.exitCode).toBe(0);
  });

  it('filas de Drivers, Essenciais e Atualizar aplicativos nunca ficam presas em running após erro inesperado e permitem nova execução', async () => {
    const dir = makeTempDir('coreshift-e3-queues-');
    const db = new CoreDatabase(join(dir, 'test.sqlite'));

    // 1) Essenciais: adaptador lança exceção inesperada no 1º item -> fila libera running e permite nova execução
    let failOnce = true;
    const essAdapter: WinGetAdapter = {
      checkAvailability: async () => ({ available: true, version: '1.9.0' }),
      checkPackageAvailable: async () => ({ state: 'available', version: '1.0' }),
      isPackageInstalled: async () => ({ state: 'not-installed', version: null }),
      installPackage: async () => {
        if (failOnce) {
          failOnce = false;
          throw new Error('CRASH_ADAPTADOR_INESPERADO');
        }
        return { exitCode: 0, stdout: 'OK', stderr: '' };
      }
    };
    const essSvc = new EssentialsInstallerService(db, undefined, essAdapter, undefined, 0);
    await essSvc.startQueue(['7zip'], true);
    await essSvc.waitForIdle();
    expect(essSvc.getQueueState().running).toBe(false);
    expect(essSvc.getQueueState().items[0]?.status).toBe('failed');

    // Nova execução deve ser aceita (fila não ficou presa!)
    await essSvc.startQueue(['7zip'], true);
    await essSvc.waitForIdle();
    expect(essSvc.getQueueState().running).toBe(false);

    // 2) Atualizar aplicativos: adaptador lança erro inesperado -> fila libera running
    const upgAdapter: WinGetAdapter = {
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
      upgradePackage: async () => {
        throw new Error('UPGRADE_CRASH');
      }
    };
    const upgSvc = new AppsUpdaterService(db, undefined, upgAdapter);
    const scan = await upgSvc.scanUpgrades();
    await upgSvc.startQueue([scan.items[0]!.offerToken], true);
    await upgSvc.waitForIdle();
    expect(upgSvc.getQueueState().running).toBe(false);
    expect(upgSvc.getQueueState().items[0]?.status).toBe('failed');

    // 3) Drivers: createRestorePoint lança timeout -> fila libera running e marca itens como não iniciados
    const drvAdapters: DriversCenterAdapters = {
      scanPnp: async () =>
        ({
          devices: [],
          motherboard: null,
          platform: {},
          companionApps: []
        }) as unknown as Awaited<ReturnType<DriversCenterAdapters['scanPnp']>>,
      downloadOfficialFile: async () => {},
      computeSha256: async () => 'a'.repeat(64),
      verifySignature: async () => ({ valid: true, status: 'Valid', signerSubject: 'CN=Test', thumbprint: '1', issuer: 'CA' }),
      exportCurrentDriver: async () => ({ exported: false, backupPath: null, detail: 'N/A' }),
      installInfDriver: async () => ({ exitCode: 0, stdout: '', stderr: '', rebootRequired: false, keptByWindows: false }),
      runOfficialInstaller: async () => ({ exitCode: 0 }),
      createRestorePoint: async () => {
        throw new Error('RESTORE_POINT_TIMEOUT');
      },
      openExternalUrl: async () => {}
    };
    const drvSvc = new DriversCenterService(db, drvAdapters);
    // Simula oferta para iniciar fila com createRestorePoint=true
    const anyDrv = drvSvc as unknown as {
      runQueueLoop: (pairs: unknown[], createRestorePoint: boolean) => Promise<void>;
      queue: { running: boolean; items: Array<{ status: string }> };
    };
    anyDrv.queue.running = true;
    anyDrv.queue.items = [{ status: 'queued' }];
    await anyDrv.runQueueLoop([], true);
    expect(drvSvc.getQueueState().running).toBe(false);
    expect(drvSvc.getQueueState().items[0]?.status).toBe('not-started');

    db.close();
  });

  it('download seguro detecta conexão derrubada no meio (truncado) e conexão travada (inatividade), apagando o arquivo parcial', async () => {
    const mod = await import('@core/security/safe-download');
    const dir = makeTempDir('coreshift-e3-dl-');

    // Servidor local que derruba no meio e trava em outra rota
    const server = http.createServer((req, res) => {
      if (req.url === '/drop') {
        res.writeHead(200, { 'Content-Length': '10000' });
        res.write('parcial-123');
        setTimeout(() => req.socket.destroy(), 30);
        return;
      }
      if (req.url === '/stall') {
        res.writeHead(200, { 'Content-Length': '10000' });
        res.write('inicio');
        // nunca envia o restante
        return;
      }
      res.writeHead(200, { 'Content-Length': '5' });
      res.end('hello');
    });

    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', () => resolveListen()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const dropDest = join(dir, 'drop.bin');
      await expect(
        mod.downloadOfficialFileSafe(`${baseUrl}/drop`, dropDest, {
          validateUrl: () => {},
          inactivityTimeoutMs: 2000
        })
      ).rejects.toThrow();
      expect(existsSync(dropDest)).toBe(false);

      const stallDest = join(dir, 'stall.bin');
      await expect(
        mod.downloadOfficialFileSafe(`${baseUrl}/stall`, stallDest, {
          validateUrl: () => {},
          inactivityTimeoutMs: 200
        })
      ).rejects.toThrow(/inatividade|timeout/i);
      expect(existsSync(stallDest)).toBe(false);
    } finally {
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    }
  });

  it('interpreta corretamente DISM 3010 (sucesso com reinício + roda SFC), SFC sem Admin / arquivos não corrigidos, e códigos positivos/negativos do WinGet', async () => {
    const dir = makeTempDir('coreshift-e3-codes-');
    const db = new CoreDatabase(join(dir, 'test.sqlite'));

    // 1) DISM 3010 -> reboot-required (sucesso) e SFC executa em seguida
    const called: string[] = [];
    const svcDism3010 = makeMaintenanceService(db, {
      async runCommand(binary, args) {
        called.push(`${binary} ${args.join(' ')}`);
        if (binary === 'dism') {
          return { exitCode: 3010, stdout: 'A operação foi concluída com êxito. Reinicialização necessária.', stderr: '' };
        }
        return {
          exitCode: 0,
          stdout: 'A Proteção de Recursos do Windows não encontrou nenhuma violação de integridade.',
          stderr: ''
        };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    });
    await svcDism3010.startMaintenance({
      operations: ['dism-restore', 'sfc-scan'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svcDism3010.waitForIdle();
    expect(svcDism3010.getQueueState().items[0]?.status).toBe('reboot-required');
    expect(svcDism3010.getQueueState().items[1]?.status).toBe('success');
    expect(called.some((c) => c.startsWith('sfc'))).toBe(true);

    // 2) SFC com código 0 mas texto "não conseguiu corrigir alguns deles" NÃO pode virar sucesso
    const svcSfcPartial = makeMaintenanceService(db, {
      async runCommand() {
        return {
          exitCode: 0,
          stdout: 'A Proteção de Recursos do Windows encontrou arquivos corrompidos, mas não conseguiu corrigir alguns deles.',
          stderr: ''
        };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    });
    await svcSfcPartial.startMaintenance({
      operations: ['sfc-scan'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svcSfcPartial.waitForIdle();
    expect(svcSfcPartial.getQueueState().items[0]?.status).not.toBe('success');

    // 3) SFC sem Administrador (código 1 com texto padrão PT/EN) informa falta de Administrador
    const svcSfcAdmin = makeMaintenanceService(db, {
      async runCommand() {
        return {
          exitCode: 1,
          stdout: 'Você deve ser um administrador executando uma sessão de console para usar o utilitário sfc.',
          stderr: ''
        };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    });
    await svcSfcAdmin.startMaintenance({
      operations: ['sfc-scan'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svcSfcAdmin.waitForIdle();
    expect(svcSfcAdmin.getQueueState().items[0]?.status).toBe('failed');
    expect(svcSfcAdmin.getQueueState().items[0]?.error).toMatch(/Administrador/i);

    // 4) WinGet: código positivo 2316632084 === -1978335212 (NO_APPLICATIONS_FOUND)
    const parsedPositive = parseWinGetListOutput('', '', 2316632084, 'Demo.App');
    expect(parsedPositive.state).toBe('not-installed');

    // 5) WinGet: -1978335189 (2316632107) é UPDATE_NOT_APPLICABLE (NÃO reinicialização!)
    const codesMod = await import('@core/security/windows-exit-codes');
    expect(codesMod.normalizeWin32ExitCode(2316632084)).toBe(-1978335212);
    expect(codesMod.isWinGetRebootRequired(2316632107)).toBe(false);
    expect(codesMod.isWinGetRebootRequired(-1978335189)).toBe(false);
    expect(codesMod.isWinGetUpdateNotApplicable(2316632107)).toBe(true);
    expect(codesMod.isWinGetRebootRequired(3010)).toBe(true);
    db.close();
  });
});
