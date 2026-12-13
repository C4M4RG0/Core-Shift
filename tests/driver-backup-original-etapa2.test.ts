import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DriverBackupManager,
  resolveDeviceGroupKey
} from '@core/drivers-center/driver-backup-manager';
import { driversCenterRemoveBackupArgsSchema } from '@shared/schemas/ipc';

const cleanupPaths: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanupPaths.push(dir);
  return dir;
}

const DAY_MS = 24 * 60 * 60 * 1000;

afterEach(() => {
  while (cleanupPaths.length > 0) {
    const p = cleanupPaths.pop()!;
    try {
      rmSync(p, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('v1.9.0 Etapa 2 — Preservação do driver Original e do último backup na retenção', () => {
  it('preserva um único backup mesmo além do limite de idade e o marca como Original, mais recente e único ponto', async () => {
    const root = makeTempDir('coreshift-bkp-e2-one-');
    const mgr = new DriverBackupManager(join(root, 'backups'));
    const now = Date.now();

    const dir = mgr.resolveBackupTargetDir('run-1', 'dev-audio');
    await mgr.recordBackupMetadata(dir, {
      runId: 'run-1',
      deviceId: 'dev-audio',
      instanceId: 'HDAUDIO\\FUNC_01&VEN_10EC\\0001',
      deviceName: 'Realtek Audio',
      infName: 'oem1.inf',
      createdAt: now - 365 * DAY_MS
    });

    const pruned = mgr.enforceRetention({ maxPerDevice: 1, maxAgeDays: 7, nowMs: now });
    expect(pruned).toBe(0);

    const list = mgr.listBackups();
    expect(list).toHaveLength(1);
    expect(list[0]!.isOriginal).toBe(true);
    expect(list[0]!.isLatest).toBe(true);
    expect(list[0]!.isOnlyRecoveryPoint).toBe(true);
    expect(existsSync(dir)).toBe(true);
  });

  it('preserva dois backups (Original e último) mesmo quando ambos excedem o limite de idade', async () => {
    const root = makeTempDir('coreshift-bkp-e2-two-');
    const mgr = new DriverBackupManager(join(root, 'backups'));
    const now = Date.now();

    const dirOld = mgr.resolveBackupTargetDir('run-1', 'dev-nic');
    const dirNew = mgr.resolveBackupTargetDir('run-2', 'dev-nic');

    const b1 = await mgr.recordBackupMetadata(dirOld, {
      runId: 'run-1',
      deviceId: 'dev-nic',
      instanceId: 'PCI\\VEN_10EC&DEV_8125\\NIC1',
      deviceName: 'Realtek 2.5GbE',
      infName: 'oem10.inf',
      createdAt: now - 250 * DAY_MS
    });
    const b2 = await mgr.recordBackupMetadata(dirNew, {
      runId: 'run-2',
      deviceId: 'dev-nic',
      instanceId: 'PCI\\VEN_10EC&DEV_8125\\NIC1',
      deviceName: 'Realtek 2.5GbE',
      infName: 'oem11.inf',
      createdAt: now - 120 * DAY_MS
    });

    const pruned = mgr.enforceRetention({ maxPerDevice: 2, maxAgeDays: 30, nowMs: now });
    expect(pruned).toBe(0);

    const list = mgr.listBackups();
    expect(list).toHaveLength(2);
    const recOld = list.find((b) => b.backupId === b1.backupId)!;
    const recNew = list.find((b) => b.backupId === b2.backupId)!;
    expect(recOld.isOriginal).toBe(true);
    expect(recOld.isLatest).toBe(false);
    expect(recNew.isOriginal).toBe(false);
    expect(recNew.isLatest).toBe(true);
    expect(existsSync(dirOld)).toBe(true);
    expect(existsSync(dirNew)).toBe(true);
  });

  it('com 4+ backups, remove apenas intermediários por quantidade e idade e preserva sempre Original antigo e mais recente', async () => {
    const root = makeTempDir('coreshift-bkp-e2-many-');
    const mgr = new DriverBackupManager(join(root, 'backups'));
    const now = Date.now();
    const instanceId = 'PCI\\VEN_8086&DEV_2725\\WIFI-MAIN';

    // 5 backups: b1 (Original, 400d), b2 (intermediário antigo, 150d), b3 (intermediário recente, 20d),
    // b4 (intermediário recente, 5d), b5 (mais recente, 1d)
    const entries = [
      { runId: 'run-1', deviceId: 'dev-wifi-v1', inf: 'oem1.inf', ageDays: 400 },
      { runId: 'run-2', deviceId: 'dev-wifi-v2', inf: 'oem2.inf', ageDays: 150 },
      { runId: 'run-3', deviceId: 'dev-wifi-v3', inf: 'oem3.inf', ageDays: 20 },
      { runId: 'run-4', deviceId: 'dev-wifi-v4', inf: 'oem4.inf', ageDays: 5 },
      { runId: 'run-5', deviceId: 'dev-wifi-v5', inf: 'oem5.inf', ageDays: 1 }
    ];

    const created = [];
    for (const e of entries) {
      const dir = mgr.resolveBackupTargetDir(e.runId, e.deviceId);
      created.push(
        await mgr.recordBackupMetadata(dir, {
          runId: e.runId,
          deviceId: e.deviceId, // deviceId varia, mas instanceId é estável!
          instanceId,
          deviceName: 'Intel Wi-Fi 6E AX210',
          infName: e.inf,
          createdAt: now - e.ageDays * DAY_MS
        })
      );
    }

    // maxPerDevice: 3 (preserva b5 + b1 + 1 intermediário mais recente b4; remove b3 por quantidade e b2 por quantidade/idade)
    const pruned = mgr.enforceRetention({ maxPerDevice: 3, maxAgeDays: 90, nowMs: now });
    expect(pruned).toBe(2);

    const remaining = mgr.listBackups();
    const remainingRuns = remaining.map((r) => r.runId).sort();
    expect(remainingRuns).toEqual(['run-1', 'run-4', 'run-5']);

    // Original (400d > 90d) foi preservado e marcado como Original
    const orig = remaining.find((r) => r.runId === 'run-1')!;
    expect(orig.isOriginal).toBe(true);
    expect(orig.isLatest).toBe(false);
    expect(existsSync(orig.backupPath)).toBe(true);

    // Mais recente preservado
    const latest = remaining.find((r) => r.runId === 'run-5')!;
    expect(latest.isLatest).toBe(true);
    expect(latest.isOriginal).toBe(false);

    // Agora testa limite de idade no único intermediário restante (b4 com 5d vs maxAgeDays: 2):
    // b4 deve ser removido, mas b1 (Original, 400d) e b5 (último, 1d) permanecem!
    const prunedAge = mgr.enforceRetention({ maxPerDevice: 5, maxAgeDays: 2, nowMs: now });
    expect(prunedAge).toBe(1);
    expect(mgr.listBackups().map((r) => r.runId).sort()).toEqual(['run-1', 'run-5']);
  });

  it('exige confirmação adicional para remoção manual do Original e permite remoção padrão de intermediários', async () => {
    const root = makeTempDir('coreshift-bkp-e2-rm-');
    const mgr = new DriverBackupManager(join(root, 'backups'));
    const now = Date.now();

    const bOrig = await mgr.recordBackupMetadata(mgr.resolveBackupTargetDir('run-1', 'dev-chip'), {
      runId: 'run-1',
      deviceId: 'dev-chip',
      instanceId: 'PCI\\VEN_1022&DEV_1480\\CHIP',
      deviceName: 'AMD Chipset',
      infName: 'oem1.inf',
      createdAt: now - 30 * DAY_MS
    });
    const bMid = await mgr.recordBackupMetadata(mgr.resolveBackupTargetDir('run-2', 'dev-chip'), {
      runId: 'run-2',
      deviceId: 'dev-chip',
      instanceId: 'PCI\\VEN_1022&DEV_1480\\CHIP',
      deviceName: 'AMD Chipset',
      infName: 'oem2.inf',
      createdAt: now - 10 * DAY_MS
    });
    await mgr.recordBackupMetadata(mgr.resolveBackupTargetDir('run-3', 'dev-chip'), {
      runId: 'run-3',
      deviceId: 'dev-chip',
      instanceId: 'PCI\\VEN_1022&DEV_1480\\CHIP',
      deviceName: 'AMD Chipset',
      infName: 'oem3.inf',
      createdAt: now - 1 * DAY_MS
    });

    // Intermediário pode ser removido com confirmed: true (sem confirmOriginal)
    const rmMid = mgr.removeBackup(bMid.backupId, true);
    expect(rmMid.removed).toBe(true);

    // Original exige confirmOriginal: true
    expect(() => mgr.removeBackup(bOrig.backupId, true)).toThrow(/ORIGINAL_BACKUP_CONFIRMATION_REQUIRED/);
    expect(existsSync(bOrig.backupPath)).toBe(true);

    // Schema IPC aceita confirmOriginal opcional e exige confirmed: true
    expect(
      driversCenterRemoveBackupArgsSchema.safeParse({
        backupId: bOrig.backupId,
        confirmed: true,
        confirmOriginal: true
      }).success
    ).toBe(true);

    const rmOrig = mgr.removeBackup(bOrig.backupId, true, { confirmOriginal: true });
    expect(rmOrig.removed).toBe(true);
    expect(rmOrig.message).toContain('Original');
    expect(existsSync(bOrig.backupPath)).toBe(false);
  });

  it('trata backups legados migrados sem data confiável como candidatos a Original, registra a inferência e agrupa por instanceId/deviceId', async () => {
    const root = makeTempDir('coreshift-bkp-e2-legacy-');
    const persistentBase = join(root, 'userData', 'drivers-backup');
    const legacyTempBase = join(root, 'legacy-temp', 'coreshift-drivers-backup');
    const logs: string[] = [];
    const fakeLogger = {
      info: (_scope: string, msg: string) => logs.push(msg),
      warn: () => {},
      error: () => {},
      debug: () => {}
    };

    // Backup legado em %TEMP% sem backup-meta.json (data mtime será a da migração — não confiável!)
    const legacyDevKey = 'dev-legacy-lan';
    const legacyDir = join(legacyTempBase, 'run-legacy-0', legacyDevKey);
    mkdirSync(legacyDir, { recursive: true });
    writeFileSync(join(legacyDir, 'rt640x64.inf'), '[Version]\r\n', 'utf8');

    const mgr = new DriverBackupManager(persistentBase, fakeLogger as never, legacyTempBase);
    const mig = mgr.migrateLegacyTempBackups(true);
    expect(mig.migratedCount).toBe(1);
    expect(logs.some((m) => m.includes('candidato a Original'))).toBe(true);

    // Adiciona 3 backups mais novos com datas confiáveis (mesmo deviceId/instanceId)
    const now = Date.now();
    for (let i = 1; i <= 3; i += 1) {
      await mgr.recordBackupMetadata(mgr.resolveBackupTargetDir(`run-new-${i}`, legacyDevKey), {
        runId: `run-new-${i}`,
        deviceId: legacyDevKey,
        instanceId: legacyDevKey,
        deviceName: 'Realtek LAN',
        infName: `oem${i}.inf`,
        createdAt: now - (4 - i) * DAY_MS // todos têm createdAt anterior ao mtime da migração!
      });
    }

    // Mesmo com mtime mais recente na cópia, o legado sem data confiável é inferido como Original
    const beforePrune = mgr.listBackups();
    const legacyRec = beforePrune.find((b) => b.runId === 'run-legacy-0')!;
    expect(legacyRec.isLegacyMigrated).toBe(true);
    expect(legacyRec.isOriginal).toBe(true);
    expect(legacyRec.originalInferred).toBe(true);
    expect(legacyRec.originalInferenceNote).toContain('sem data confiável');

    // Retenção com maxPerDevice: 2 remove apenas os intermediários (run-new-1 e run-new-2),
    // preservando o legado Original (run-legacy-0) e o mais recente confiável (run-new-3)!
    const pruned = mgr.enforceRetention({ maxPerDevice: 2, maxAgeDays: 90, nowMs: now });
    expect(pruned).toBe(2);
    expect(mgr.listBackups().map((b) => b.runId).sort()).toEqual(['run-legacy-0', 'run-new-3']);

    // Fallback de agrupamento: instanceId tem prioridade; quando vazio, usa deviceId
    expect(resolveDeviceGroupKey({ instanceId: 'PCI\\VEN_10EC\\1', deviceId: 'dev-a' })).toBe('pci\\ven_10ec\\1');
    expect(resolveDeviceGroupKey({ instanceId: '  ', deviceId: 'DEV-FALLBACK' })).toBe('dev-fallback');
  });
});
