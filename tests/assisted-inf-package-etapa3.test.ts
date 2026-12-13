import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DriversCenterService,
  type DriversCenterAdapters
} from '@core/drivers-center/drivers-center-service';
import {
  buildZipBuffer,
  extractZipSafely,
  parseInfCatalogFileDirective
} from '@core/drivers-center/inf-package';
import type { MotherboardComponentPackage } from '@core/drivers-center/motherboard-catalog';
import { evaluateAuthenticodeSignature } from '@core/security/authenticode';
import { computeFileSha256 } from '@core/security/verified-staging';
import { CoreDatabase } from '@core/storage/database';
import type { PnpScanRawPayload } from '@shared/types/drivers-center';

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

const BASE_PAYLOAD: PnpScanRawPayload = {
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
      instanceId: 'PCI\\VEN_8086&DEV_2725\\1',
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
      subsys: null,
      isComposite: false,
      isBluetooth: false
    }
  ],
  companionApps: []
};

describe('Etapa 3 — Entrega assisted-inf (extração segura .zip, diretiva CatalogFile e verificação do .cat)', () => {
  it('fluxo completo: pacote válido chama verifySignature no .cat e pnputil no .inf; rejeita catálogo ausente, publicador divergente e INF sem CatalogFile', async () => {
    const dbDir = makeTempDir('coreshift-s3-db-');
    const db = new CoreDatabase(join(dbDir, 's3.sqlite'));

    let zipBufferToServe: Buffer = Buffer.alloc(0);
    let sigSubject = 'CN=Intel Corporation, O=Intel Corporation, C=US';
    let lastVerifiedPath = '';
    let lastInstalledInfPath = '';
    let installCalls = 0;

    const adapters: DriversCenterAdapters = {
      async scanPnp() {
        return BASE_PAYLOAD;
      },
      async downloadOfficialFile(_url, destPath) {
        writeFileSync(destPath, zipBufferToServe);
      },
      computeSha256(filePath) {
        return computeFileSha256(filePath);
      },
      async verifySignature(filePath, expectedPublisher) {
        lastVerifiedPath = filePath;
        return evaluateAuthenticodeSignature(
          {
            status: 'Valid',
            signerSubject: sigSubject,
            thumbprint: '11223344556677889900AABBCCDDEEFF00112233',
            issuer: 'CN=DigiCert Trusted G4, O="DigiCert, Inc.", C=US'
          },
          expectedPublisher
        );
      },
      async exportCurrentDriver() {
        return { exported: false, backupPath: null, detail: 'Sem backup no teste.' };
      },
      async installInfDriver(infPath) {
        installCalls += 1;
        lastInstalledInfPath = infPath;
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
      join(dbDir, 'drivers-backup')
    );
    const report = await svc.scan();
    const dev = report.motherboard[0]!;
    const offer = dev.offers[0]!;
    expect(offer.delivery).toBe('assisted-inf');

    // 1. Pacote válido (.zip com driver.inf + CatalogFile.NTamd64 + driver.cat)
    zipBufferToServe = buildZipBuffer({
      'Drivers/Netwtw08.inf':
        '[Version]\r\nSignature="$WINDOWS NT$"\r\nCatalogFile.NTamd64=netwtw08.cat ; catalogo assinado\r\n',
      'Drivers/netwtw08.cat': 'signed-catalog-bytes',
      'Drivers/Netwtw08.sys': 'driver-binary'
    });
    sigSubject = 'CN=Intel Corporation, O=Intel Corporation, C=US';

    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: offer.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();

    expect(installCalls).toBe(1);
    expect(lastVerifiedPath.toLowerCase().endsWith('netwtw08.cat')).toBe(true);
    expect(lastInstalledInfPath.toLowerCase().endsWith('netwtw08.inf')).toBe(true);

    // 2. Catálogo (.cat) ausente no pacote -> bloqueado antes do pnputil
    zipBufferToServe = buildZipBuffer({
      'Drivers/Netwtw08.inf': '[Version]\r\nSignature="$WINDOWS NT$"\r\nCatalogFile=missing.cat\r\n'
    });
    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: offer.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();

    expect(installCalls).toBe(1);
    expect(svc.getQueueState().items[0]?.status).toBe('failed');
    expect(svc.getQueueState().items[0]?.message).toMatch(/CATALOG_FILE_MISSING|Catálogo/i);
    expect(svc.getQueueState().items[0]?.fallbackManualUrl).toBe(offer.sourceUrl);

    // 3. Catálogo (.cat) de outro publicador -> rejeitado pela função da Etapa 1
    zipBufferToServe = buildZipBuffer({
      'Netwtw08.inf': '[Version]\r\nCatalogFile=netwtw08.cat\r\n',
      'netwtw08.cat': 'catalog-from-other-vendor'
    });
    sigSubject = 'CN=Intel Corporation, O=Other Publisher LLC, C=US';
    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: offer.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();

    expect(installCalls).toBe(1);
    expect(svc.getQueueState().items[0]?.status).toBe('failed');
    expect(svc.getQueueState().items[0]?.message).toMatch(/catálogo|publicador divergente/i);

    // 4. INF sem diretiva CatalogFile -> bloqueado antes do pnputil
    zipBufferToServe = buildZipBuffer({
      'Netwtw08.inf': '[Version]\r\nSignature="$WINDOWS NT$"\r\nClass=Net\r\n',
      'netwtw08.cat': 'unused-catalog'
    });
    sigSubject = 'CN=Intel Corporation, O=Intel Corporation, C=US';
    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: offer.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();

    expect(installCalls).toBe(1);
    expect(svc.getQueueState().items[0]?.status).toBe('failed');
    expect(svc.getQueueState().items[0]?.message).toMatch(/INF_MISSING_CATALOG_DIRECTIVE|CatalogFile/i);

    db.close();
  });

  it('extração segura bloqueia Zip-Slip e limite de tamanho; parser de INF suporta UTF-16LE e CatalogFile por arquitetura', async () => {
    const dir = makeTempDir('coreshift-s3-zip-');

    // Zip-Slip (../escape.inf) bloqueado
    const slipZip = join(dir, 'slip.zip');
    writeFileSync(slipZip, buildZipBuffer({ '../escape.inf': '[Version]\nCatalogFile=a.cat' }));
    await expect(extractZipSafely(slipZip, join(dir, 'out-slip'))).rejects.toThrow(/ZIP_PATH_TRAVERSAL/);

    // Limite de tamanho total bloqueado
    const bigZip = join(dir, 'big.zip');
    writeFileSync(bigZip, buildZipBuffer({ 'payload.bin': Buffer.alloc(4096, 65) }));
    await expect(
      extractZipSafely(bigZip, join(dir, 'out-big'), { maxTotalBytes: 1024 })
    ).rejects.toThrow(/ZIP_LIMIT_EXCEEDED/);

    // UTF-16LE com BOM + seleção de arquitetura x64 vs arm64
    const infText =
      '[Version]\r\nCatalogFile=generic.cat\r\nCatalogFile.NTamd64="driver_x64.cat"\r\nCatalogFile.NTarm64=driver_arm64.cat\r\n';
    const utf16Bom = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(infText, 'utf16le')]);
    expect(parseInfCatalogFileDirective(utf16Bom, 'x64')).toBe('driver_x64.cat');
    expect(parseInfCatalogFileDirective(utf16Bom, 'arm64')).toBe('driver_arm64.cat');
  });
});
