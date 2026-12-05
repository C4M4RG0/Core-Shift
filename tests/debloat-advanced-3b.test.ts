import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OPTIMIZATION_CATALOG } from '@optimizations/catalog';
import { OptimizationEngine } from '@core/optimization-engine/engine';
import type { RegistryReader } from '@core/optimization-engine/registry-reader';
import type { RegistryWriter } from '@core/optimization-engine/registry-writer';
import { BackupService } from '@core/backup/backup-service';
import { CoreDatabase } from '@core/storage/database';
import { AppsManager, isElevatedRemovalAllowed, type DismExecutor } from '@core/windows-mgmt/apps-manager';
import type { RegistryData, RegistryHive, RegistryReadResult, SystemContext } from '@shared/types/optimization';

class MemoryRegistry implements RegistryReader, RegistryWriter {
  private readonly store = new Map<string, { type: 'REG_DWORD' | 'REG_SZ'; value: RegistryData }>();

  private k(hive: RegistryHive, key: string, name: string): string {
    return `${hive}\\${key}\\${name}`.toLowerCase();
  }

  seed(hive: RegistryHive, key: string, name: string, type: 'REG_DWORD' | 'REG_SZ', value: RegistryData): void {
    this.store.set(this.k(hive, key, name), { type, value });
  }

  async read(hive: RegistryHive, key: string, name: string): Promise<RegistryReadResult> {
    const found = this.store.get(this.k(hive, key, name));
    if (!found) return { exists: false, type: null, value: null };
    return { exists: true, type: found.type, value: found.value };
  }

  async write(hive: RegistryHive, key: string, name: string, valueType: 'REG_DWORD' | 'REG_SZ', value: RegistryData) {
    this.store.set(this.k(hive, key, name), { type: valueType, value });
    return { ok: true };
  }

  async deleteValue(hive: RegistryHive, key: string, name: string) {
    this.store.delete(this.k(hive, key, name));
    return { ok: true };
  }
}

const tempDirs: string[] = [];

function createBackup(): { backup: BackupService; db: CoreDatabase } {
  const dir = mkdtempSync(join(tmpdir(), 'coreshift-3b-'));
  tempDirs.push(dir);
  const db = new CoreDatabase(join(dir, 'test.sqlite'));
  return { backup: new BackupService(db), db };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

const USER_NOTEBOOK_CTX: SystemContext = {
  isWindows11: true,
  build: 26100,
  editionId: 'Core',
  chassis: 'notebook',
  gpuVendors: ['Intel'],
  userIsAdmin: false
};

const ADMIN_DESKTOP_CTX: SystemContext = {
  isWindows11: true,
  build: 26100,
  editionId: 'Professional',
  chassis: 'desktop',
  gpuVendors: ['AMD'],
  userIsAdmin: true
};

describe('Etapa 3B — Personalização, Ajustes de Sistema e Remoção Elevada via DISM', () => {
  it('bloqueia ajustes HKLM sem Admin e bloqueia Num Lock em notebooks, aplicando e revertendo com Admin', async () => {
    const reg = new MemoryRegistry();
    reg.seed('HKCU', 'Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', 'SystemUsesLightTheme', 'REG_DWORD', 1);
    reg.seed('HKCU', 'Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', 'AppsUseLightTheme', 'REG_DWORD', 1);
    reg.seed('HKLM', 'SYSTEM\\CurrentControlSet\\Control\\FileSystem', 'LongPathsEnabled', 'REG_DWORD', 0);

    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reg, { allowApply: true, writer: reg });

    const simUser = await engine.simulate(
      [
        'windows.personalization.dark-mode',
        'windows.system.enable-long-paths',
        'windows.edge.disable-startup-boost',
        'windows.keyboard.numlock-on-startup'
      ],
      USER_NOTEBOOK_CTX
    );

    expect(simUser.items.find((i) => i.id === 'windows.personalization.dark-mode')?.willApply).toBe(true);
    expect(simUser.items.find((i) => i.id === 'windows.system.enable-long-paths')?.blockedBy).toContain('REQUIRES_ADMIN');
    expect(simUser.items.find((i) => i.id === 'windows.edge.disable-startup-boost')?.blockedBy).toContain('REQUIRES_ADMIN');
    expect(simUser.items.find((i) => i.id === 'windows.keyboard.numlock-on-startup')?.blockedBy).toContain('INCOMPATIBLE');

    const { backup, db } = createBackup();
    const applyRep = await engine.apply(
      [
        'windows.personalization.dark-mode',
        'windows.system.enable-long-paths',
        'windows.edge.disable-startup-boost',
        'windows.privacy.required-diagnostic-data'
      ],
      ADMIN_DESKTOP_CTX,
      backup,
      { label: 'Teste 3B' }
    );

    expect(applyRep.summary.applied).toBe(4);
    expect((await reg.read('HKLM', 'SYSTEM\\CurrentControlSet\\Control\\FileSystem', 'LongPathsEnabled')).value).toBe(1);
    expect((await reg.read('HKLM', 'SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection', 'AllowTelemetry')).value).toBe(1);

    const revertRep = await engine.revertSnapshot(applyRep.snapshotId!, backup);
    expect(revertRep.summary.reverted).toBe(4);
    expect((await reg.read('HKLM', 'SYSTEM\\CurrentControlSet\\Control\\FileSystem', 'LongPathsEnabled')).value).toBe(0);
    expect((await reg.read('HKLM', 'SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection', 'AllowTelemetry')).exists).toBe(false);

    db.close();
  });

  it('executa DISM sem shell para provisionados/features/capabilities permitidos e detecta reboot (3010)', async () => {
    const dism: DismExecutor = vi.fn(async (args) => {
      if (args.includes('/FeatureName:Recall')) {
        return { exitCode: 3010, stdout: 'Reboot required', stderr: '' };
      }
      return { exitCode: 0, stdout: 'Success', stderr: '' };
    });

    const mgr = new AppsManager(undefined, undefined, undefined, undefined, undefined, dism);

    const provRes = await mgr.removeElevatedDebloatItem(
      'appx-provisioned',
      'Clipchamp.Clipchamp',
      'Clipchamp.Clipchamp_3.0.0_neutral_~_yxz26nhyzhsrt'
    );
    expect(provRes.removed).toBe(true);
    expect(provRes.rebootRequired).toBe(false);
    expect(dism).toHaveBeenCalledWith([
      '/Online',
      '/Remove-ProvisionedAppxPackage',
      '/PackageName:Clipchamp.Clipchamp_3.0.0_neutral_~_yxz26nhyzhsrt'
    ]);

    const recallRes = await mgr.removeElevatedDebloatItem('optional-feature', 'Recall', 'Recall');
    expect(recallRes.removed).toBe(true);
    expect(recallRes.rebootRequired).toBe(true);

    const capRes = await mgr.removeElevatedDebloatItem('capability', 'MathRecognizer', 'MathRecognizer~~~~0.0.1.0');
    expect(capRes.removed).toBe(true);
    expect(dism).toHaveBeenCalledWith([
      '/Online',
      '/Remove-Capability',
      '/CapabilityName:MathRecognizer~~~~0.0.1.0'
    ]);
  });

  it('bloqueia componentes protegidos, autenticação e acessibilidade na remoção elevada sem chamar DISM', async () => {
    const dism = vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '' }));
    const mgr = new AppsManager(undefined, undefined, undefined, undefined, undefined, dism);

    await expect(
      mgr.removeElevatedDebloatItem(
        'appx-provisioned',
        'Microsoft.WindowsStore',
        'Microsoft.WindowsStore_22401.1_neutral_~_8wekyb3d8bbwe'
      )
    ).rejects.toThrow(/APP_PROTECTED/);

    await expect(
      mgr.removeElevatedDebloatItem('optional-feature', 'MediaPlayback', 'MediaPlayback')
    ).rejects.toThrow(/APP_PROTECTED/);

    await expect(
      mgr.removeElevatedDebloatItem('capability', 'Hello.Face', 'Hello.Face.20134~~~~0.0.1.0')
    ).rejects.toThrow(/APP_PROTECTED/);

    await expect(
      mgr.removeElevatedDebloatItem('capability', 'Language.Speech', 'Language.Speech~~~pt-BR~0.0.1.0')
    ).rejects.toThrow(/APP_PROTECTED/);

    expect(dism).not.toHaveBeenCalled();
    expect(isElevatedRemovalAllowed('capability', 'OpenSSH.Client', 'OpenSSH.Client~~~~0.0.1.0').allowed).toBe(false);
  });
});
