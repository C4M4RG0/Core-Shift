import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoreDatabase } from '@core/storage/database';
import { AppsUpdaterService } from '@core/windows-mgmt/apps-updater';
import { EssentialsInstallerService } from '@core/windows-mgmt/essentials-installer';
import { WinGetQueueLock } from '@core/windows-mgmt/winget-lock';
import {
  parseWinGetUpgradeOutput,
  type WinGetAdapter,
  type WinGetUpgradesListResult
} from '@core/windows-mgmt/winget-adapter';
import { CleanupManager } from '@core/windows-mgmt/cleanup-manager';
import {
  SystemMaintenanceService,
  type MaintenanceExecutor
} from '@core/tools/maintenance-service';
import type { SystemInfo } from '@shared/types/system';
import { simulatedFixedVolume } from './fixtures/simulated-volume';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeDb(): CoreDatabase {
  const dir = makeTempDir('coreshift-um-db-');
  return new CoreDatabase(join(dir, 'test.sqlite'));
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('Atualizar aplicativos (WinGet)', () => {
  it('interpreta saída pt-BR/en-US, bloqueia IDs truncados e pacotes fixados, e permite Chrome/WinRAR/VLC', () => {
    const stdout = [
      'Nome                         ID                           Versão      Disponível  Origem',
      '-----------------------------------------------------------------------------------------',
      'Google Chrome                Google.Chrome                130.0.1     131.0.0     winget',
      'WinRAR                       RARLab.WinRAR                7.00.0      7.01.0      winget',
      'VLC media player             VideoLAN.VLC                 3.0.20      3.0.21      winget',
      'App Com ID Truncado          Vendor.SuperLongPackageNa…   1.0.0       1.1.0       winget',
      '4 atualizações disponíveis.',
      '',
      'Os seguintes pacotes têm uma atualização disponível, mas exigem direcionamento explícito para atualização (fixados):',
      'Nome                         ID                           Versão      Disponível  Origem',
      '-----------------------------------------------------------------------------------------',
      'Pacote Fixado                Vendor.PinnedApp             2.0.0       2.1.0       winget'
    ].join('\n');

    const parsed = parseWinGetUpgradeOutput(stdout, '', 0);
    expect(parsed.status).toBe('ok');
    expect(parsed.items.length).toBe(5);

    const chrome = parsed.items.find((e) => e.wingetId === 'Google.Chrome');
    const winrar = parsed.items.find((e) => e.wingetId === 'RARLab.WinRAR');
    const vlc = parsed.items.find((e) => e.wingetId === 'VideoLAN.VLC');
    const truncated = parsed.items.find((e) => e.wingetId.includes('…'));
    const pinned = parsed.items.find((e) => e.wingetId === 'Vendor.PinnedApp');

    expect(chrome?.idTruncated).toBe(false);
    expect(winrar?.idTruncated).toBe(false);
    expect(vlc?.idTruncated).toBe(false);
    expect(truncated?.idTruncated).toBe(true);
    expect(pinned?.pinned).toBe(true);
  });

  it('seleção parcial executa apenas o pacote confirmado, rejeita ID truncado e registra histórico', async () => {
    const db = makeDb();
    let chromeUpgraded = false;
    const upgradedIds: string[] = [];

    const adapter: WinGetAdapter = {
      async checkAvailability() {
        return { available: true, version: 'v1.9.25180' };
      },
      async isPackageInstalled(id) {
        if (id === 'Google.Chrome' && chromeUpgraded) {
          return { state: 'installed', version: '131.0.0' };
        }
        return { state: 'not-installed', version: null };
      },
      async checkPackageAvailable() {
        return { state: 'available', version: null };
      },
      async installPackage() {
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      async listUpgrades(): Promise<WinGetUpgradesListResult> {
        return {
          status: 'ok',
          items: chromeUpgraded
            ? [
                {
                  name: 'VLC media player',
                  wingetId: 'VideoLAN.VLC',
                  installedVersion: '3.0.20',
                  availableVersion: '3.0.21',
                  source: 'winget',
                  idTruncated: false,
                  pinned: false
                }
              ]
            : [
                {
                  name: 'Google Chrome',
                  wingetId: 'Google.Chrome',
                  installedVersion: '130.0.1',
                  availableVersion: '131.0.0',
                  source: 'winget',
                  idTruncated: false,
                  pinned: false
                },
                {
                  name: 'VLC media player',
                  wingetId: 'VideoLAN.VLC',
                  installedVersion: '3.0.20',
                  availableVersion: '3.0.21',
                  source: 'winget',
                  idTruncated: false,
                  pinned: false
                },
                {
                  name: 'Truncated App',
                  wingetId: 'Vendor.Truncated…',
                  installedVersion: '1.0',
                  availableVersion: '2.0',
                  source: 'winget',
                  idTruncated: true,
                  pinned: false
                }
              ]
        };
      },
      async upgradePackage(id) {
        upgradedIds.push(id);
        if (id === 'Google.Chrome') chromeUpgraded = true;
        return { exitCode: 0, stdout: 'Successfully installed', stderr: '' };
      }
    };

    const updater = new AppsUpdaterService(db, undefined, adapter, new WinGetQueueLock());
    const scan = await updater.scanUpgrades();
    expect(scan.status).toBe('ok');

    const chrome = scan.items.find((i) => i.wingetId === 'Google.Chrome')!;
    const truncated = scan.items.find((i) => i.idTruncated)!;
    expect(chrome.eligible).toBe(true);
    expect(truncated.eligible).toBe(false);

    // Tentar iniciar com ID truncado deve falhar
    await expect(updater.startQueue([truncated.offerToken], true)).rejects.toThrow(/elegível|selecionado|INELIGIBLE/i);

    // Seleção parcial: apenas Google Chrome
    await updater.startQueue([chrome.offerToken], true);
    await updater.waitForIdle();

    expect(upgradedIds).toEqual(['Google.Chrome']);
    const state = updater.getQueueState();
    expect(state.items[0]?.status).toBe('updated');
    expect(db.listOperations(10).length).toBeGreaterThan(0);
    db.close();
  });

  it('exige nova revisão (needs-review) quando a versão disponível muda após a confirmação', async () => {
    const db = makeDb();
    let scanCount = 0;

    const adapter: WinGetAdapter = {
      async checkAvailability() {
        return { available: true, version: 'v1.9' };
      },
      async isPackageInstalled() {
        return { state: 'not-installed', version: null };
      },
      async checkPackageAvailable() {
        return { state: 'available', version: null };
      },
      async installPackage() {
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      async listUpgrades(): Promise<WinGetUpgradesListResult> {
        scanCount += 1;
        return {
          status: 'ok',
          items: [
            {
              name: 'WinRAR',
              wingetId: 'RARLab.WinRAR',
              installedVersion: '7.00',
              availableVersion: scanCount === 1 ? '7.01' : '7.02',
              source: 'winget',
              idTruncated: false,
              pinned: false
            }
          ]
        };
      },
      async upgradePackage() {
        throw new Error('Não deveria executar upgrade quando a versão mudou');
      }
    };

    const updater = new AppsUpdaterService(db, undefined, adapter, new WinGetQueueLock());
    const scan = await updater.scanUpgrades();
    const token = scan.items[0]!.offerToken;

    await updater.startQueue([token], true);
    await updater.waitForIdle();

    const state = updater.getQueueState();
    expect(state.items[0]?.status).toBe('needs-review');
    db.close();
  });

  it('trata UAC recusado (1223) como falha e continua para o próximo pacote da fila', async () => {
    const db = makeDb();
    let secondDone = false;

    const adapter: WinGetAdapter = {
      async checkAvailability() {
        return { available: true, version: 'v1.9' };
      },
      async isPackageInstalled(id) {
        if (id === 'Vendor.AppOK' && secondDone) {
          return { state: 'installed', version: '2.0' };
        }
        return { state: 'installed', version: '1.0' };
      },
      async checkPackageAvailable() {
        return { state: 'available', version: null };
      },
      async installPackage() {
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      async listUpgrades(): Promise<WinGetUpgradesListResult> {
        const items = [
          {
            name: 'App UAC',
            wingetId: 'Vendor.AppUAC',
            installedVersion: '1.0',
            availableVersion: '2.0',
            source: 'winget',
            idTruncated: false,
            pinned: false
          }
        ];
        if (!secondDone) {
          items.push({
            name: 'App OK',
            wingetId: 'Vendor.AppOK',
            installedVersion: '1.0',
            availableVersion: '2.0',
            source: 'winget',
            idTruncated: false,
            pinned: false
          });
        }
        return { status: 'ok', items };
      },
      async upgradePackage(id) {
        if (id === 'Vendor.AppUAC') {
          return { exitCode: 1223, stdout: '', stderr: 'The operation was canceled by the user.' };
        }
        secondDone = true;
        return { exitCode: 0, stdout: 'OK', stderr: '' };
      }
    };

    const updater = new AppsUpdaterService(db, undefined, adapter, new WinGetQueueLock());
    const scan = await updater.scanUpgrades();
    await updater.startQueue(
      scan.items.map((i) => i.offerToken),
      true
    );
    await updater.waitForIdle();

    const state = updater.getQueueState();
    expect(state.items[0]?.status).toBe('failed');
    expect(state.items[0]?.message).toMatch(/elevação|UAC/i);
    expect(state.items[1]?.status).toBe('updated');
    db.close();
  });

  it('compartilha controle de concorrência com Instalar essenciais (bloqueia fila simultânea)', async () => {
    const db = makeDb();
    const sharedLock = new WinGetQueueLock();

    let releaseInstall!: () => void;
    const installGate = new Promise<void>((resolve) => {
      releaseInstall = resolve;
    });

    const adapter: WinGetAdapter = {
      async checkAvailability() {
        return { available: true, version: 'v1.9' };
      },
      async isPackageInstalled() {
        return { state: 'not-installed', version: null };
      },
      async checkPackageAvailable() {
        return { state: 'available', version: '1.0' };
      },
      async installPackage() {
        await installGate;
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      async listUpgrades(): Promise<WinGetUpgradesListResult> {
        return {
          status: 'ok',
          items: [
            {
              name: 'VLC',
              wingetId: 'VideoLAN.VLC',
              installedVersion: '3.0.20',
              availableVersion: '3.0.21',
              source: 'winget',
              idTruncated: false,
              pinned: false
            }
          ]
        };
      },
      async upgradePackage() {
        return { exitCode: 0, stdout: '', stderr: '' };
      }
    };

    const essentials = new EssentialsInstallerService(db, undefined, adapter, undefined, 0, sharedLock);
    const updater = new AppsUpdaterService(db, undefined, adapter, sharedLock);

    const scan = await updater.scanUpgrades();
    await essentials.startQueue(['git'], true);

    await expect(updater.startQueue([scan.items[0]!.offerToken], true)).rejects.toThrow(
      /QUEUE_ALREADY_RUNNING/
    );

    releaseInstall();
    await essentials.waitForIdle();
    db.close();
  });
});

describe('Manutenção do sistema', () => {
  const fakeSystemInfo = {
    os: { userIsAdmin: true },
    volumes: [{ letter: 'C:', fileSystem: 'NTFS', sizeBytes: 500_000_000_000, freeBytes: 100_000_000_000 }]
  } as unknown as SystemInfo;

  it('executa DISM antes do SFC e pausa SFC (awaiting-decision) se DISM falhar', async () => {
    const db = makeDb();
    const executed: string[] = [];

    const executor: MaintenanceExecutor = {
      async runCommand(binary, args) {
        executed.push(`${binary} ${args.join(' ')}`);
        if (binary === 'dism') {
          return { exitCode: 1, stdout: '', stderr: 'Error: 0x800f081f The source files could not be found.' };
        }
        return { exitCode: 0, stdout: 'OK', stderr: '' };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    };

    const svc = new SystemMaintenanceService(
      { getSystemInfo: async () => fakeSystemInfo },
      { flushDns: async () => ({ ok: true, message: 'Cache DNS limpo.', executedAt: Date.now() }) },
      {
        scan: async () => ({ scanId: 'scan-mock-1', scannedAt: Date.now(), categories: [], totalReclaimableBytes: 0, totalFiles: 0 }),
        preparePlan: async () => ({
          planId: 'plan-mock-1',
          scanId: 'scan-mock-1',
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
          planId: 'plan-mock-1',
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

    // Envia SFC antes de DISM propositalmente para testar reordenação canônica
    await svc.startMaintenance({
      operations: ['sfc-scan', 'dism-restore'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svc.waitForIdle();

    const state = svc.getQueueState();
    expect(state.items.map((i) => i.id)).toEqual(['dism-restore', 'sfc-scan']);
    expect(state.items[0]?.status).toBe('failed');
    expect(state.items[0]?.summary).toMatch(/fonte de reparação/i);
    expect(state.items[1]?.status).toBe('awaiting-decision');
    expect(executed.length).toBe(1);
    db.close();
  });

  it('diferencia chkdsk /f agendado (comprovado via BootExecute) de prompt localizado inconclusivo', async () => {
    const db = makeDb();

    let bootReads = 0;
    const scheduledExecutor: MaintenanceExecutor = {
      async runCommand() {
        return {
          exitCode: 0,
          stdout: 'This volume will be checked the next time the system restarts.',
          stderr: ''
        };
      },
      async readBootExecute() {
        bootReads += 1;
        return bootReads === 1
          ? ['autocheck autochk *']
          : ['autocheck autochk *', 'autocheck autochk /r \\??\\C:'];
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    };

    const svc1 = new SystemMaintenanceService(
      { getSystemInfo: async () => fakeSystemInfo },
      { flushDns: async () => ({ ok: true, message: 'OK', executedAt: Date.now() }) },
      {
        scan: async () => ({ scanId: 'scan-mock-1', scannedAt: Date.now(), categories: [], totalReclaimableBytes: 0, totalFiles: 0 }),
        preparePlan: async () => ({
          planId: 'plan-mock-1',
          scanId: 'scan-mock-1',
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
          planId: 'plan-mock-1',
          executedAt: Date.now(),
          reclaimedBytes: 0,
          deletedFiles: 0,
          skippedFiles: 0,
          errors: []
        })
      },
      db,
      scheduledExecutor
    );

    await svc1.startMaintenance({
      operations: ['chkdsk-fix'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true,
      confirmChkdskFix: true
    });
    await svc1.waitForIdle();
    expect(svc1.getQueueState().items[0]?.status).toBe('scheduled-reboot');

    const promptExecutor: MaintenanceExecutor = {
      async runCommand() {
        return {
          exitCode: 3,
          stdout: 'Não é possível bloquear a unidade atual. Deseja agendar a verificação deste volume? (S/N)',
          stderr: ''
        };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    };

    const svc2 = new SystemMaintenanceService(
      { getSystemInfo: async () => fakeSystemInfo },
      { flushDns: async () => ({ ok: true, message: 'OK', executedAt: Date.now() }) },
      {
        scan: async () => ({ scanId: 'scan-mock-1', scannedAt: Date.now(), categories: [], totalReclaimableBytes: 0, totalFiles: 0 }),
        preparePlan: async () => ({
          planId: 'plan-mock-1',
          scanId: 'scan-mock-1',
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
          planId: 'plan-mock-1',
          executedAt: Date.now(),
          reclaimedBytes: 0,
          deletedFiles: 0,
          skippedFiles: 0,
          errors: []
        })
      },
      db,
      promptExecutor
    );

    await svc2.startMaintenance({
      operations: ['chkdsk-fix'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true,
      confirmChkdskFix: true
    });
    await svc2.waitForIdle();
    expect(svc2.getQueueState().items[0]?.status).toBe('inconclusive');
    db.close();
  });

  it('pausa antes de executar quando ponto de restauração está indisponível e permite continuar após revisão', async () => {
    const db = makeDb();
    let dnsCalls = 0;

    const executor: MaintenanceExecutor = {
      async runCommand() {
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      async createRestorePoint() {
        return {
          status: 'unavailable',
          message: 'Proteção do Sistema desativada.'
        };
      }
    };

    const svc = new SystemMaintenanceService(
      { getSystemInfo: async () => fakeSystemInfo },
      {
        flushDns: async () => {
          dnsCalls += 1;
          return { ok: true, message: 'Cache DNS limpo.', executedAt: Date.now() };
        }
      },
      {
        scan: async () => ({ scanId: 'scan-mock-1', scannedAt: Date.now(), categories: [], totalReclaimableBytes: 0, totalFiles: 0 }),
        preparePlan: async () => ({
          planId: 'plan-mock-1',
          scanId: 'scan-mock-1',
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
          planId: 'plan-mock-1',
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

    await svc.startMaintenance({
      operations: ['flush-dns'],
      createRestorePoint: true,
      tempScopes: [],
      confirmed: true
    });
    await svc.waitForIdle();

    expect(dnsCalls).toBe(0);
    expect(svc.getQueueState().restorePoint.status).toBe('unavailable');
    expect(svc.getQueueState().items[0]?.status).toBe('not-started');

    // Usuário revisa e escolhe continuar sem ponto de restauração
    await svc.startMaintenance({
      operations: ['flush-dns'],
      createRestorePoint: true,
      tempScopes: [],
      confirmed: true,
      continueIfRestorePointFails: true
    });
    await svc.waitForIdle();

    expect(dnsCalls).toBe(1);
    expect(svc.getQueueState().items[0]?.status).toBe('success');
    db.close();
  });

  it('CleanupManager ignora symlinks/junções (lstat) e preserva alvo externo', async () => {
    const root = makeTempDir('coreshift-clean-root-');
    const outside = makeTempDir('coreshift-clean-outside-');
    const outsideFile = join(outside, 'precious.txt');
    writeFileSync(outsideFile, 'nao apagar', 'utf8');

    const normalFile = join(root, 'temp-file.tmp');
    writeFileSync(normalFile, '1234567890', 'utf8');

    const linkPath = join(root, 'redirected-dir');
    let symlinkCreated = false;
    try {
      symlinkSync(outside, linkPath, 'junction');
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }

    const prevTemp = process.env.TEMP;
    process.env.TEMP = root;
    try {
      const manager = new CleanupManager(undefined, undefined, undefined, simulatedFixedVolume);
      const scan = await manager.scan();
      const userTemp = scan.categories.find((c) => c.id === 'user-temp');
      expect(userTemp?.accessible).toBe(true);
      expect(userTemp?.reclaimableBytes).toBe(10);

      const plan = await manager.preparePlan({ scanId: scan.scanId, categories: ['user-temp'] });
      const exec = await manager.executePlan(plan.planId, true);
      expect(exec.deletedFiles).toBe(1);
      expect(exec.reclaimedBytes).toBe(10);
      // Arquivo fora da pasta temp e junção permanecem intactos
      expect(existsSync(outsideFile)).toBe(true);
      if (symlinkCreated) {
        expect(existsSync(linkPath)).toBe(true);
      }
    } finally {
      process.env.TEMP = prevTemp;
    }
  });
});
