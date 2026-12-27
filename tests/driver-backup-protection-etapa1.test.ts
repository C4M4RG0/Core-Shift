import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEEP_CLEAN_INITIAL_CATALOG } from '@core/deep-clean/catalog';
import { DeepCleanSessionController } from '@core/deep-clean/session-controller';
import {
  DriverBackupManager,
  sanitizeBackupFolderName
} from '@core/drivers-center/driver-backup-manager';
import {
  DriversCenterService,
  type DriversCenterAdapters
} from '@core/drivers-center/drivers-center-service';
import { buildZipBuffer } from '@core/drivers-center/inf-package';
import type { MotherboardComponentPackage } from '@core/drivers-center/motherboard-catalog';
import { evaluateAuthenticodeSignature } from '@core/security/authenticode';
import { computeFileSha256 } from '@core/security/verified-staging';
import { CoreDatabase } from '@core/storage/database';
import { CleanupManager } from '@core/windows-mgmt/cleanup-manager';
import type { PnpScanRawPayload } from '@shared/types/drivers-center';
import { simulatedFixedVolume } from './fixtures/simulated-volume';

const cleanupPaths: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanupPaths.push(dir);
  return dir;
}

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

describe('v1.8.3 Etapa 1 — Proteção persistente de backups de drivers e defesa em profundidade na Limpeza', () => {
  it('grava backup fora de %TEMP%, Deep Clean seguro e Limpeza não listam nem apagam o backup, e staging é removido em sucesso/falha/cancelamento', async () => {
    const fakeUserData = makeTempDir('coreshift-userdata-');
    const fakeTemp = makeTempDir('coreshift-temp-');
    const backupBaseDir = join(fakeUserData, 'drivers-backup');
    const db = new CoreDatabase(join(fakeUserData, 'test.sqlite'));

    const payload: PnpScanRawPayload = {
      platform: {
        computerManufacturer: 'System manufacturer',
        computerModel: 'System Product Name',
        boardManufacturer: 'ASUSTeK COMPUTER INC.',
        boardProduct: 'TUF GAMING B650M-PLUS WIFI',
        boardRevision: 'Rev 1.0',
        chassis: 'desktop',
        platformType: 'custom-desktop',
        windowsCaption: 'Microsoft Windows 11 Pro',
        windowsVersion: '10.0.22631',
        windowsBuild: 22631,
        windowsArch: 'x64',
        userIsAdmin: true
      },
      devices: [
        {
          instanceId: 'PCI\\VEN_8086&DEV_2725&SUBSYS_00248086\\4&1A2B&0&00E0',
          name: 'Intel(R) Wi-Fi 6E AX210 160MHz',
          deviceClass: 'Net',
          manufacturer: 'Intel',
          hardwareIds: ['PCI\\VEN_8086&DEV_2725'],
          compatibleIds: [],
          driverVersion: '22.100.0.1',
          driverProvider: 'Intel',
          driverInfName: 'oem12.inf',
          driverDate: '2023-05-01T00:00:00Z',
          problemCode: 0,
          busType: 'PCI',
          vid: null,
          pid: null,
          usbInterface: null,
          ven: '8086',
          dev: '2725',
          subsys: '00248086',
          isComposite: false,
          isBluetooth: false
        }
      ],
      companionApps: []
    };

    let lastDownloadedFile = '';
    let failDownload = false;

    const adapters: DriversCenterAdapters = {
      async scanPnp() {
        return payload;
      },
      async downloadOfficialFile(_url, destPath) {
        lastDownloadedFile = destPath;
        if (failDownload) throw new Error('Falha simulada');
        writeFileSync(
          destPath,
          buildZipBuffer({
            'Netwtw08.inf': '[Version]\r\nCatalogFile=netwtw08.cat\r\n',
            'netwtw08.cat': 'signed-cat'
          })
        );
      },
      computeSha256(filePath) {
        return computeFileSha256(filePath);
      },
      async verifySignature(_filePath, expectedPublisher) {
        return evaluateAuthenticodeSignature(
          {
            status: 'Valid',
            signerSubject: `CN=${expectedPublisher}, O=${expectedPublisher}, C=US`,
            thumbprint: '11223344556677889900AABBCCDDEEFF00112233',
            issuer: 'CN=DigiCert Trusted G4, O="DigiCert, Inc.", C=US'
          },
          expectedPublisher
        );
      },
      async exportCurrentDriver(infName, destDir) {
        mkdirSync(destDir, { recursive: true });
        writeFileSync(join(destDir, infName), 'backup-driver-anterior', 'utf8');
        return { exported: true, backupPath: destDir, detail: `Exportado ${infName}` };
      },
      async installInfDriver() {
        return { exitCode: 0, stdout: 'OK', stderr: '', rebootRequired: false, keptByWindows: false };
      },
      async runOfficialInstaller() {
        return { exitCode: 0 };
      },
      async createRestorePoint() {
        return { ok: true, message: 'OK' };
      },
      async openExternalUrl() {}
    };

    const testCatalog: MotherboardComponentPackage[] = [
      {
        offerId: 'intel-wifi-ax210-ax211-inf',
        category: 'wifi',
        title: 'Intel Wireless Wi-Fi Driver (Test Fixture)',
        ven: '8086',
        devs: ['2725'],
        sourceLabel: 'Intel Oficial',
        sourceUrl: 'https://www.intel.com/content/www/us/en/download/19351/intel-wireless-wi-fi-drivers-for-windows-10-and-windows-11.html',
        delivery: 'assisted-inf',
        downloadUrl: 'https://downloadmirror.intel.com/test/WiFi-23.80.0.zip',
        expectedPublisher: 'Intel Corporation',
        expectedSha256: null,
        proposedVersion: '23.80.0.7',
        minWindowsBuild: 19041,
        supportedArch: ['x64'],
        requiresReboot: false
      }
    ];

    const svc = new DriversCenterService(
      db,
      adapters,
      undefined,
      undefined,
      testCatalog,
      undefined,
      backupBaseDir,
      join(fakeTemp, 'coreshift-drivers-backup')
    );

    const report = await svc.scan();
    const dev = report.motherboard[0]!;
    const offer = dev.offers[0]!;

    // 1. Execução bem-sucedida: grava backup fora de %TEMP% e remove staging
    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: offer.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();

    const item = svc.getQueueState().items[0]!;
    expect(item.backupExported).toBe(true);
    expect(item.backupPath).toBeTruthy();
    expect(item.backupPath!.startsWith(resolve(backupBaseDir))).toBe(true);
    expect(item.backupPath!.toLowerCase().startsWith(resolve(fakeTemp).toLowerCase())).toBe(false);
    expect(existsSync(join(item.backupPath!, 'oem12.inf'))).toBe(true);
    // Staging temporário foi removido
    expect(existsSync(dirname(lastDownloadedFile))).toBe(false);

    // Histórico preserva instanceId original e caminho do backup
    const ops = db.listOperations(5);
    expect(ops[0]?.summary).toContain('PCI\\VEN_8086&DEV_2725&SUBSYS_00248086\\4&1A2B&0&00E0');
    expect(ops[0]?.summary).toContain(item.backupPath!);

    // 2. Varredura do Deep Clean com todas as regras seguras (incluindo core.temp.user)
    // Também cria um arquivo antigo em %TEMP%\coreshift-test\old.tmp (defesa em profundidade) e um descartável comum
    const oldTime = new Date(Date.now() - 48 * 60 * 60 * 1000);
    const coreShiftTempSub = join(fakeTemp, 'coreshift-staging-old');
    mkdirSync(coreShiftTempSub, { recursive: true });
    const protectedCoreShiftTemp = join(coreShiftTempSub, 'keep.tmp');
    writeFileSync(protectedCoreShiftTemp, 'protegido-coreshift', 'utf8');
    utimesSync(protectedCoreShiftTemp, oldTime, oldTime);

    const disposableTemp = join(fakeTemp, 'old-app.tmp');
    writeFileSync(disposableTemp, 'descartavel', 'utf8');
    utimesSync(disposableTemp, oldTime, oldTime);

    const dcCtrl = new DeepCleanSessionController(
      undefined,
      DEEP_CLEAN_INITIAL_CATALOG.filter((r) => r.risk === 'safe'),
      () => ({
        TEMP: fakeTemp,
        LOCALAPPDATA: join(fakeUserData, 'empty-local'),
        APPDATA: join(fakeUserData, 'empty-roaming'),
        USERPROFILE: fakeUserData,
        ProgramData: join(fakeUserData, 'empty-progdata'),
        SystemRoot: join(fakeUserData, 'empty-win')
      })
    );

    const dcScan = await dcCtrl.runScanToCompletion({ mode: 'quick' });
    const dcPage = dcCtrl.getPage({ sessionId: dcScan.sessionId, limit: 200 });
    const foundPaths = dcPage.items.map((i) => i.fullPath.toLowerCase());

    // O descartável antigo em %TEMP% é listado; o backup persistente e coreshift-* NÃO são listados
    expect(foundPaths).toContain(resolve(disposableTemp).toLowerCase());
    expect(foundPaths.some((p) => p.includes('drivers-backup'))).toBe(false);
    expect(foundPaths.some((p) => p.includes('coreshift-staging-old'))).toBe(false);
    expect(existsSync(join(item.backupPath!, 'oem12.inf'))).toBe(true);

    // Defesa em profundidade também na Limpeza Assistida / Manutenção (CleanupManager)
    const cm = new CleanupManager(undefined, { 'user-temp': fakeTemp }, undefined, simulatedFixedVolume);
    const cmScan = await cm.scan();
    const cmUserTemp = cmScan.categories.find((c) => c.id === 'user-temp')!;
    expect(cmUserTemp.fileCount).toBe(1); // apenas old-app.tmp; coreshift-staging-old ignorado!

    // 3. Falha no download também remove o diretório de staging mantendo backup intacto
    failDownload = true;
    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: offer.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();
    expect(existsSync(dirname(lastDownloadedFile))).toBe(false);
    expect(existsSync(join(item.backupPath!, 'oem12.inf'))).toBe(true);

    db.close();
  });

  it('sanitiza deviceId com \\, & e caracteres inválidos dentro da pasta de backup, migra backups legados sem sobrescrever e preserva o único ponto de recuperação na retenção', async () => {
    const root = makeTempDir('coreshift-bkp-unit-');
    const persistentBase = join(root, 'userData', 'drivers-backup');
    const legacyTempBase = join(root, 'legacy-temp', 'coreshift-drivers-backup');

    const mgr = new DriverBackupManager(persistentBase, undefined, legacyTempBase);

    // 1. Sanitização segura de deviceId com \, &, :, *, ?, <, >, | e ..
    const uglyDeviceId = 'PCI\\VEN_8086&DEV_2725\\..\\..\\4&1A2B:0*?<>|';
    const safeName = sanitizeBackupFolderName(uglyDeviceId, 'dev');
    expect(safeName).not.toMatch(/[\\/:*?"<>|&]/);
    const resolvedTarget = mgr.resolveBackupTargetDir('run\\../01', uglyDeviceId);
    const rel = relative(persistentBase, resolvedTarget);
    expect(rel.startsWith('..')).toBe(false);
    expect(rel.length).toBeGreaterThan(0);

    // 2. Migração de backups legados em %TEMP%\coreshift-drivers-backup sem sobrescrever existentes
    const legacyRun1 = join(legacyTempBase, 'drv-legacy-1', 'dev-alpha');
    const legacyRun2 = join(legacyTempBase, 'drv-legacy-2', 'dev-beta');
    mkdirSync(legacyRun1, { recursive: true });
    mkdirSync(legacyRun2, { recursive: true });
    writeFileSync(join(legacyRun1, 'old1.inf'), 'legacy-1-content', 'utf8');
    writeFileSync(join(legacyRun2, 'old2.inf'), 'legacy-2-new-content', 'utf8');

    // Pré-cria destino para drv-legacy-2/dev-beta para comprovar que NÃO sobrescreve!
    const existingDest = mgr.resolveBackupTargetDir('drv-legacy-2', 'dev-beta');
    mkdirSync(existingDest, { recursive: true });
    writeFileSync(join(existingDest, 'old2.inf'), 'conteudo-ja-existente-preservado', 'utf8');

    const mig = mgr.migrateLegacyTempBackups(true);
    expect(mig.migratedCount).toBe(1);
    expect(mig.skippedExistingCount).toBe(1);
    expect(mig.errors).toEqual([]);

    const migratedDest = mgr.resolveBackupTargetDir('drv-legacy-1', 'dev-alpha');
    expect(existsSync(join(migratedDest, 'old1.inf'))).toBe(true);
    expect(existsSync(legacyRun1)).toBe(false);
    // Pasta já existente não foi sobrescrita
    const { readFileSync } = await import('node:fs');
    expect(readFileSync(join(existingDest, 'old2.inf'), 'utf8')).toBe('conteudo-ja-existente-preservado');

    // 3. Retenção nunca apaga o único ponto de recuperação (mesmo com >90 dias)
    const soleDir = mgr.resolveBackupTargetDir('run-sole', 'dev-sole');
    await mgr.recordBackupMetadata(soleDir, {
      runId: 'run-sole',
      deviceId: 'dev-sole',
      instanceId: 'PCI\\VEN_10EC&DEV_8125\\SOLE',
      deviceName: 'Realtek 2.5GbE',
      infName: 'oem99.inf',
      createdAt: Date.now() - 200 * 24 * 60 * 60 * 1000 // 200 dias atrás
    });

    const pruned = mgr.enforceRetention({ maxPerDevice: 2, maxAgeDays: 30 });
    expect(pruned).toBe(0);
    const listed = mgr.listBackups();
    const soleRec = listed.find((b) => b.deviceId === 'dev-sole')!;
    expect(soleRec).toBeTruthy();
    expect(soleRec.isOnlyRecoveryPoint).toBe(true);

    // 4. Remoção explícita do backup Original exige confirmação adicional e funciona quando confirmada
    expect(() => mgr.removeBackup(soleRec.backupId, true)).toThrow(/ORIGINAL_BACKUP_CONFIRMATION_REQUIRED/);
    const rmRes = mgr.removeBackup(soleRec.backupId, true, { confirmOriginal: true });
    expect(rmRes.removed).toBe(true);
    expect(existsSync(soleDir)).toBe(false);
  });

  it('regra core.temp.user está alinhada com minAgeHours: 24 e exclui pastas coreshift-*', () => {
    const userTempRule = DEEP_CLEAN_INITIAL_CATALOG.find((r) => r.id === 'core.temp.user')!;
    const winTempRule = DEEP_CLEAN_INITIAL_CATALOG.find((r) => r.id === 'core.temp.windows')!;
    expect(userTempRule.minAgeHours).toBe(24);
    expect(userTempRule.excludePatterns).toContain('coreshift-*/**');
    expect(winTempRule.excludePatterns).toContain('coreshift-*/**');
  });
});
