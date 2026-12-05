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
import {
  AppsManager,
  type AppxRemover,
  type DismExecutor,
  type RawDebloatExtendedInventory,
  type RawInstalledApp
} from '@core/windows-mgmt/apps-manager';
import type { DebloatQueueState } from '@shared/types/management';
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

  async deleteKey(hive: RegistryHive, key: string) {
    const prefix = `${hive}\\${key}\\`.toLowerCase();
    for (const k of Array.from(this.store.keys())) {
      if (k.startsWith(prefix)) this.store.delete(k);
    }
    return { ok: true };
  }
}

const tempDirs: string[] = [];

function createBackup(): { backup: BackupService; db: CoreDatabase } {
  const dir = mkdtempSync(join(tmpdir(), 'coreshift-e2e-'));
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

describe('Etapa 4 — Validação integrada (Win10, Win11, LTSC, Store/WinGet intactos, idempotência e reversão)', () => {
  it('Windows 11 24H2: lote Debloat preserva Microsoft Store e WinGet intactos mesmo sob tentativa de remoção', async () => {
    const installedAppx = new Set<string>([
      'Microsoft.WindowsStore_22401.1_x64__8wekyb3d8bbwe',
      'Microsoft.DesktopAppInstaller_1.24.25200.0_x64__8wekyb3d8bbwe',
      'Microsoft.BingNews_4.55.0_x64__8wekyb3d8bbwe',
      'Clipchamp.Clipchamp_3.1.0_x64__yxz26nhyzhsrt'
    ]);

    const fetcher = async (): Promise<{ apps: RawInstalledApp[] }> => ({
      apps: Array.from(installedAppx).map((full) => {
        const name = full.split('_')[0]!;
        return {
          name,
          displayName: name,
          publisher: 'Microsoft Corporation',
          version: '1.0.0',
          category: 'store-appx',
          packageFullName: full,
          signatureKind: 'Store'
        };
      })
    });

    const remover: AppxRemover = vi.fn(async (pkg) => {
      installedAppx.delete(pkg);
      return { exitCode: 0, stderr: '' };
    });

    const mgr = new AppsManager(
      undefined,
      fetcher,
      undefined,
      async (): Promise<RawDebloatExtendedInventory> => ({
        isAdmin: false,
        provisionedAccessible: false,
        provisionedError: 'Usuário comum',
        provisioned: [],
        optionalFeaturesAccessible: false,
        optionalFeaturesError: 'Usuário comum',
        optionalFeatures: [],
        capabilitiesAccessible: false,
        capabilitiesError: 'Usuário comum',
        capabilities: []
      }),
      remover
    );

    const finalState = await new Promise<DebloatQueueState>((resolve) => {
      mgr.startDebloatBatch(
        [
          {
            name: 'Microsoft.WindowsStore',
            packageFullName: 'Microsoft.WindowsStore_22401.1_x64__8wekyb3d8bbwe',
            displayName: 'Microsoft Store'
          },
          {
            name: 'Microsoft.DesktopAppInstaller',
            packageFullName: 'Microsoft.DesktopAppInstaller_1.24.25200.0_x64__8wekyb3d8bbwe',
            displayName: 'App Installer (WinGet)'
          },
          {
            name: 'Microsoft.BingNews',
            packageFullName: 'Microsoft.BingNews_4.55.0_x64__8wekyb3d8bbwe',
            displayName: 'Microsoft Notícias'
          },
          {
            name: 'Clipchamp.Clipchamp',
            packageFullName: 'Clipchamp.Clipchamp_3.1.0_x64__yxz26nhyzhsrt',
            displayName: 'Clipchamp'
          }
        ],
        resolve
      );
    });

    // Store e WinGet bloqueados e preservados; BingNews e Clipchamp removidos
    expect(finalState.items.find((i) => i.name === 'Microsoft.WindowsStore')?.status).toBe('blocked-protected');
    expect(finalState.items.find((i) => i.name === 'Microsoft.DesktopAppInstaller')?.status).toBe('blocked-protected');
    expect(finalState.items.find((i) => i.name === 'Microsoft.BingNews')?.status).toBe('removed');
    expect(finalState.items.find((i) => i.name === 'Clipchamp.Clipchamp')?.status).toBe('removed');

    // Releitura do inventário confirma Store e WinGet presentes e protegidos
    const postInventory = await mgr.getDebloatInventory();
    expect(postInventory.items.find((i) => i.systemIdentifier === 'Microsoft.WindowsStore')?.status).toBe('protected');
    expect(postInventory.items.find((i) => i.systemIdentifier === 'Microsoft.DesktopAppInstaller')?.status).toBe('protected');
    expect(postInventory.items.find((i) => i.catalogId === 'app.bing-news')?.status).toBe('absent');
    expect(postInventory.items.find((i) => i.catalogId === 'app.clipchamp')?.status).toBe('absent');
  });

  it('edição LTSC (EnterpriseS) sem Store nem apps promocionais: inventário limpo e preferências reversíveis idempotentes', async () => {
    const ltscCtx: SystemContext = {
      isWindows11: false,
      build: 19044,
      editionId: 'EnterpriseS',
      chassis: 'desktop',
      gpuVendors: ['Intel'],
      userIsAdmin: true
    };

    const mgr = new AppsManager(
      undefined,
      async () => ({ apps: [] }),
      undefined,
      async () => ({
        isAdmin: true,
        provisionedAccessible: true,
        provisionedError: null,
        provisioned: [],
        optionalFeaturesAccessible: true,
        optionalFeaturesError: null,
        optionalFeatures: [{ featureName: 'MicrosoftWindowsPowerShellV2Root', state: 'Enabled' }],
        capabilitiesAccessible: true,
        capabilitiesError: null,
        capabilities: [{ name: 'App.StepsRecorder~~~~0.0.1.0', state: 'Installed' }]
      }),
      undefined,
      vi.fn<DismExecutor>(async () => ({ exitCode: 0, stdout: 'OK', stderr: '' }))
    );

    const inv = await mgr.getDebloatInventory();
    // Apps promocionais não estão presentes no LTSC
    expect(inv.items.find((i) => i.catalogId === 'app.clipchamp')?.status).toBe('absent');
    expect(inv.items.find((i) => i.catalogId === 'app.bing-news')?.status).toBe('absent');
    // Optional Feature PowerShell 2.0 e Capability StepsRecorder presentes e elegíveis com Admin
    expect(inv.items.find((i) => i.catalogId === 'feat.powershell-v2')?.elevatedRemovable).toBe(true);
    expect(inv.items.find((i) => i.catalogId === 'app.steps-recorder')?.elevatedRemovable).toBe(true);

    // Ciclo completo de preferências + reexecução idempotente + reversão em LTSC
    const reg = new MemoryRegistry();
    reg.seed('HKCU', 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', 'Hidden', 'REG_DWORD', 2);
    reg.seed('HKCU', 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', 'HideFileExt', 'REG_DWORD', 1);

    const { backup, db } = createBackup();
    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reg, { allowApply: true, writer: reg });

    const ids = [
      'windows.explorer.show-hidden-files',
      'windows.explorer.show-file-extensions',
      'windows.taskbar.always-show-tray-icons',
      'windows.system.enable-long-paths'
    ];

    const firstApply = await engine.apply(ids, ltscCtx, backup, { label: 'LTSC E2E' });
    expect(firstApply.summary.applied).toBe(4);

    // Reexecução (idempotência): segunda simulação deve marcar todos como ALREADY_APPLIED
    const secondSim = await engine.simulate(ids, ltscCtx);
    expect(secondSim.summary.willApply).toBe(0);
    expect(secondSim.items.every((i) => i.blockedBy.includes('ALREADY_APPLIED'))).toBe(true);

    // Reversão completa + verificação de integridade SHA-256
    const snap = backup.getSnapshot(firstApply.snapshotId!);
    expect(snap?.integrityOk).toBe(true);
    const rev = await engine.revertSnapshot(firstApply.snapshotId!, backup);
    expect(rev.summary.reverted).toBe(4);
    expect(rev.summary.failed).toBe(0);

    // Após reverter, pode ser aplicado novamente
    const afterRevertSim = await engine.simulate(ids, ltscCtx);
    expect(afterRevertSim.summary.willApply).toBe(4);

    db.close();
  });
});
