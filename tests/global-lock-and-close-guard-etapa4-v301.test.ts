import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  dialog: { showMessageBoxSync: vi.fn(() => 0) }
}));
import { DriversCenterService } from '@core/drivers-center/drivers-center-service';
import { GpuDriversService } from '@core/gpu-drivers/gpu-drivers-service';
import { globalWindowsOpLock } from '@core/security/windows-op-lock';
import { CoreDatabase } from '@core/storage/database';
import { SystemMaintenanceService } from '@core/tools/maintenance-service';
import { ToolsService } from '@core/tools/tools-service';
import { AppsManager } from '@core/windows-mgmt/apps-manager';
import { AppsUpdaterService } from '@core/windows-mgmt/apps-updater';
import { EssentialsInstallerService } from '@core/windows-mgmt/essentials-installer';
import { CloseConfirmationCoordinator } from '@main/windows/close-guard';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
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

describe('v3.0.1 Etapa 4 — Trava única de operações do Windows e aviso único ao fechar', () => {
  it('trava global bloqueia operações conflitantes nomeando a operação ativa, impede corrida simultânea e libera em finally', async () => {
    const dir = makeTempDir('coreshift-v301-e4-lock-');
    const db = new CoreDatabase(join(dir, 'lock.sqlite'));

    const tools = new ToolsService();
    const fakeHw = { getSystemInfo: async () => ({ os: { userIsAdmin: true }, volumes: [{ letter: 'C:' }] }) } as unknown as ConstructorParameters<typeof SystemMaintenanceService>[0];
    const fakeNet = { flushDns: async () => ({ ok: true, message: 'ok' }) } as unknown as ConstructorParameters<typeof SystemMaintenanceService>[1];
    const fakeCleanup = {} as unknown as ConstructorParameters<typeof SystemMaintenanceService>[2];
    const maintenance = new SystemMaintenanceService(fakeHw, fakeNet, fakeCleanup, db);
    const drivers = new DriversCenterService(
      db,
      fakeHw as unknown as ConstructorParameters<typeof DriversCenterService>[1],
      undefined as unknown as ConstructorParameters<typeof DriversCenterService>[2]
    );
    const gpuDrivers = new GpuDriversService(
      fakeHw as unknown as ConstructorParameters<typeof GpuDriversService>[0],
      db,
      undefined as unknown as ConstructorParameters<typeof GpuDriversService>[2]
    );
    const essentials = new EssentialsInstallerService(db);
    const updater = new AppsUpdaterService(db);
    const apps = new AppsManager();

    // Simula operação ativa na trava única
    const hold = globalWindowsOpLock.acquire('test-active', 'Manutenção do sistema');
    try {
      await expect(tools.runIntegrityCheck('sfc-verify')).rejects.toThrow(/WINDOWS_OP_LOCKED.*Manutenção do sistema/i);
      await expect(
        maintenance.startMaintenance({
          operations: ['flush-dns'],
          createRestorePoint: false,
          tempScopes: [],
          confirmed: true
        })
      ).rejects.toThrow(/WINDOWS_OP_LOCKED.*Manutenção do sistema/i);
      await expect(
        drivers.startQueue({
          selections: [{ deviceId: 'dev1', offerId: 'off1' }],
          createRestorePoint: false,
          confirmed: true
        })
      ).rejects.toThrow(/WINDOWS_OP_LOCKED.*Manutenção do sistema/i);
      await expect(gpuDrivers.startOffer('gpu1', 'offer1', true)).rejects.toThrow(
        /WINDOWS_OP_LOCKED.*Manutenção do sistema/i
      );
      await expect(essentials.startQueue(['7zip'], true)).rejects.toThrow(
        /WINDOWS_OP_LOCKED.*Manutenção do sistema/i
      );
      await expect(updater.startQueue(['tok1'], true)).rejects.toThrow(
        /WINDOWS_OP_LOCKED.*Manutenção do sistema/i
      );
      expect(() =>
        apps.startDebloatBatch([
          { name: 'Pkg', packageFullName: 'Pkg_1.0_x64__abc', displayName: 'Pkg' }
        ])
      ).toThrow(/WINDOWS_OP_LOCKED.*Manutenção do sistema/i);
    } finally {
      hold.release();
    }

    // Após liberar, duas chamadas simultâneas à Manutenção iniciam apenas UMA
    const holder: { resolve: (() => void) | null } = { resolve: null };
    const blockingExec = {
      createRestorePoint: async () => ({ ok: true, message: 'ok' }),
      runSfc: async () => {
        await new Promise<void>((r) => {
          holder.resolve = r;
        });
        return { exitCode: 0, stdout: 'A Proteção de Recursos do Windows não encontrou nenhuma violação de integridade.', stderr: '', durationMs: 5, terminationReason: 'completed' as const };
      },
      checkChkdskScheduled: async () => false
    };
    const m2 = new SystemMaintenanceService(fakeHw, fakeNet, fakeCleanup, db, blockingExec as unknown as ConstructorParameters<typeof SystemMaintenanceService>[4]);
    const [r1, r2] = await Promise.allSettled([
      m2.startMaintenance({ operations: ['sfc-scan'], createRestorePoint: false, tempScopes: [], confirmed: true }),
      m2.startMaintenance({ operations: ['sfc-scan'], createRestorePoint: false, tempScopes: [], confirmed: true })
    ]);
    const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled');
    const rejected = [r1, r2].filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    // Libera operação e confirma que a trava global fica livre depois
    for (let i = 0; i < 20 && !holder.resolve && m2.getQueueState().running; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    holder.resolve?.();
    for (let i = 0; i < 40 && m2.getQueueState().running; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    expect(globalWindowsOpLock.getActive()).toBeNull();

    db.close();
  });

  it('CloseConfirmationCoordinator pergunta exatamente 1 vez ao fechar pelo X, pela bandeja ou no desligamento, e volta a perguntar se cancelar', () => {
    const activeOps = () => ['Instalação de drivers'];

    // Cenário 1: Fechar pelo X (close) seguido de before-quit -> confirma na 1ª, NÃO pergunta na 2ª
    const box1 = vi.fn().mockReturnValue(1); // "Fechar mesmo assim"
    const coord1 = new CloseConfirmationCoordinator();
    expect(coord1.confirmExitAttempt(null, activeOps, box1)).toBe(true); // win.on('close')
    expect(coord1.confirmExitAttempt(null, activeOps, box1)).toBe(true); // app.on('before-quit')
    expect(box1).toHaveBeenCalledTimes(1);

    // Cenário 2: Sair pela bandeja (onQuit) seguido de win.on('close') e before-quit -> exatamente 1 pergunta
    const box2 = vi.fn().mockReturnValue(1);
    const coord2 = new CloseConfirmationCoordinator();
    expect(coord2.confirmExitAttempt(null, activeOps, box2)).toBe(true); // tray onQuit
    expect(coord2.confirmExitAttempt(null, activeOps, box2)).toBe(true); // win.on('close')
    expect(coord2.confirmExitAttempt(null, activeOps, box2)).toBe(true); // app.on('before-quit')
    expect(box2).toHaveBeenCalledTimes(1);

    // Cenário 3: Usuário cancela na 1ª tentativa -> janela fica aberta; 2ª tentativa volta a perguntar
    const box3 = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(1);
    const coord3 = new CloseConfirmationCoordinator();
    expect(coord3.confirmExitAttempt(null, activeOps, box3)).toBe(false);
    expect(coord3.confirmExitAttempt(null, activeOps, box3)).toBe(true);
    expect(box3).toHaveBeenCalledTimes(2);
  });
});
