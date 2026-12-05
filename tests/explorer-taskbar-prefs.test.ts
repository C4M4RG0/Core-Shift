import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OPTIMIZATION_CATALOG } from '@optimizations/catalog';
import { OptimizationEngine } from '@core/optimization-engine/engine';
import { parseRegQueryOutput, type RegistryReader } from '@core/optimization-engine/registry-reader';
import type { RegistryWriter } from '@core/optimization-engine/registry-writer';
import { BackupService } from '@core/backup/backup-service';
import { CoreDatabase } from '@core/storage/database';
import { toolsRestartExplorerArgsSchema } from '@shared/schemas/ipc';
import type { RegistryData, RegistryHive, RegistryReadResult, SystemContext } from '@shared/types/optimization';

class MemoryRegistry implements RegistryReader, RegistryWriter {
  private readonly store = new Map<string, { type: 'REG_DWORD' | 'REG_SZ'; value: RegistryData }>();
  public readonly deletedKeys: string[] = [];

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

  async write(
    hive: RegistryHive,
    key: string,
    name: string,
    valueType: 'REG_DWORD' | 'REG_SZ',
    value: RegistryData
  ) {
    this.store.set(this.k(hive, key, name), { type: valueType, value });
    return { ok: true };
  }

  async deleteValue(hive: RegistryHive, key: string, name: string) {
    this.store.delete(this.k(hive, key, name));
    return { ok: true };
  }

  async deleteKey(hive: RegistryHive, key: string) {
    const prefix = `${hive}\\${key}\\`.toLowerCase();
    this.deletedKeys.push(`${hive}\\${key}`);
    for (const k of Array.from(this.store.keys())) {
      if (k.startsWith(prefix)) this.store.delete(k);
    }
    return { ok: true };
  }
}

const tempDirs: string[] = [];

function createBackup(): { backup: BackupService; db: CoreDatabase } {
  const dir = mkdtempSync(join(tmpdir(), 'coreshift-3a-'));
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

const WIN10_CTX: SystemContext = {
  isWindows11: false,
  build: 19045,
  editionId: 'Professional',
  chassis: 'desktop',
  gpuVendors: ['NVIDIA'],
  userIsAdmin: false
};

const WIN11_21H2_CTX: SystemContext = {
  isWindows11: true,
  build: 22000,
  editionId: 'Professional',
  chassis: 'desktop',
  gpuVendors: ['AMD'],
  userIsAdmin: false
};

const WIN11_24H2_CTX: SystemContext = {
  isWindows11: true,
  build: 26100,
  editionId: 'Professional',
  chassis: 'desktop',
  gpuVendors: ['AMD'],
  userIsAdmin: false
};

describe('Etapa 3A — Preferências reversíveis do Explorador e Barra de Tarefas', () => {
  it('aplica regras estritas de compatibilidade por OS e build (Win10 vs Win11 21H2 vs Win11 24H2)', async () => {
    const reg = new MemoryRegistry();
    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reg, { allowApply: true, writer: reg });

    const simWin10 = await engine.simulate(
      [
        'windows.explorer.classic-context-menu',
        'windows.taskbar.align-left',
        'windows.taskbar.hide-widgets',
        'windows.taskbar.end-task',
        'windows.taskbar.always-show-tray-icons',
        'windows.explorer.show-hidden-files'
      ],
      WIN10_CTX
    );

    expect(simWin10.items.find((i) => i.id === 'windows.explorer.classic-context-menu')?.blockedBy).toContain('INCOMPATIBLE');
    expect(simWin10.items.find((i) => i.id === 'windows.taskbar.align-left')?.blockedBy).toContain('INCOMPATIBLE');
    expect(simWin10.items.find((i) => i.id === 'windows.taskbar.hide-widgets')?.blockedBy).toContain('INCOMPATIBLE');
    expect(simWin10.items.find((i) => i.id === 'windows.taskbar.end-task')?.blockedBy).toContain('INCOMPATIBLE');
    expect(simWin10.items.find((i) => i.id === 'windows.taskbar.always-show-tray-icons')?.willApply).toBe(true);
    expect(simWin10.items.find((i) => i.id === 'windows.explorer.show-hidden-files')?.willApply).toBe(true);

    const simWin11Old = await engine.simulate(
      ['windows.explorer.classic-context-menu', 'windows.taskbar.end-task', 'windows.taskbar.always-show-tray-icons'],
      WIN11_21H2_CTX
    );
    expect(simWin11Old.items.find((i) => i.id === 'windows.explorer.classic-context-menu')?.willApply).toBe(true);
    expect(simWin11Old.items.find((i) => i.id === 'windows.taskbar.end-task')?.blockedBy).toContain('INCOMPATIBLE');
    expect(simWin11Old.items.find((i) => i.id === 'windows.taskbar.always-show-tray-icons')?.blockedBy).toContain('INCOMPATIBLE');

    const simWin11New = await engine.simulate(['windows.taskbar.end-task'], WIN11_24H2_CTX);
    expect(simWin11New.items[0]?.willApply).toBe(true);
  });

  it('aplica e reverte com exclusão de chave o menu de contexto clássico do Windows 11 e preferências do Explorador', async () => {
    const reg = new MemoryRegistry();
    reg.seed('HKCU', 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', 'Hidden', 'REG_DWORD', 2);
    reg.seed('HKCU', 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', 'HideFileExt', 'REG_DWORD', 1);
    reg.seed('HKCU', 'Control Panel\\Mouse', 'MouseSpeed', 'REG_SZ', '1');
    reg.seed('HKCU', 'Control Panel\\Mouse', 'MouseThreshold1', 'REG_SZ', '6');
    reg.seed('HKCU', 'Control Panel\\Mouse', 'MouseThreshold2', 'REG_SZ', '10');

    const { backup, db } = createBackup();
    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reg, { allowApply: true, writer: reg });

    const ids = [
      'windows.explorer.classic-context-menu',
      'windows.explorer.show-hidden-files',
      'windows.explorer.show-file-extensions',
      'windows.input.disable-mouse-acceleration'
    ];

    const applyRep = await engine.apply(ids, WIN11_24H2_CTX, backup, { label: 'Teste 3A' });
    expect(applyRep.summary.applied).toBe(4);
    expect(applyRep.snapshotId).toBeTruthy();

    // Verifica estado aplicado
    const clsidKey = 'Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32';
    expect((await reg.read('HKCU', clsidKey, '')).exists).toBe(true);
    expect((await reg.read('HKCU', 'Control Panel\\Mouse', 'MouseSpeed')).value).toBe('0');

    // Reverte snapshot completo
    const revertRep = await engine.revertSnapshot(applyRep.snapshotId!, backup);
    expect(revertRep.summary.reverted).toBe(4);
    expect(revertRep.summary.failed).toBe(0);

    // Chave CLSID InprocServer32 deve ter sido deletada por deleteKey
    expect(reg.deletedKeys).toContain(`HKCU\\${clsidKey}`);
    expect((await reg.read('HKCU', clsidKey, '')).exists).toBe(false);

    // Preferências anteriores restauradas com exatidão
    expect((await reg.read('HKCU', 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', 'Hidden')).value).toBe(2);
    expect((await reg.read('HKCU', 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', 'HideFileExt')).value).toBe(1);
    expect((await reg.read('HKCU', 'Control Panel\\Mouse', 'MouseSpeed')).value).toBe('1');
    expect((await reg.read('HKCU', 'Control Panel\\Mouse', 'MouseThreshold1')).value).toBe('6');
    expect((await reg.read('HKCU', 'Control Panel\\Mouse', 'MouseThreshold2')).value).toBe('10');

    db.close();
  });

  it('interpreta corretamente o valor padrão (Default) e (Padrão) na saída do reg.exe', () => {
    const outEn = `
HKEY_CURRENT_USER\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32
    (Default)    REG_SZ    
`;
    const outPt = `
HKEY_CURRENT_USER\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32
    (Padrão)    REG_SZ    
`;
    expect(parseRegQueryOutput(outEn, '')).toEqual({ exists: true, type: 'REG_SZ', value: '' });
    expect(parseRegQueryOutput(outPt, '')).toEqual({ exists: true, type: 'REG_SZ', value: '' });
  });

  it('exige confirmação explícita no schema IPC para reiniciar o Windows Explorer', () => {
    expect(toolsRestartExplorerArgsSchema.safeParse({ confirmed: true }).success).toBe(true);
    expect(toolsRestartExplorerArgsSchema.safeParse({ confirmed: false }).success).toBe(false);
    expect(toolsRestartExplorerArgsSchema.safeParse({}).success).toBe(false);
    vi.restoreAllMocks();
  });
});
