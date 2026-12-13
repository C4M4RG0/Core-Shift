import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DriversCenterService,
  type DriversCenterAdapters
} from '@core/drivers-center/drivers-center-service';
import { buildZipBuffer } from '@core/drivers-center/inf-package';
import type { MotherboardComponentPackage } from '@core/drivers-center/motherboard-catalog';
import type { GpuDriverFeedProvider, OfficialPackageDescriptor } from '@core/gpu-drivers/compatibility';
import {
  GpuDriversService,
  type GpuInstallerAdapters
} from '@core/gpu-drivers/gpu-drivers-service';
import { evaluateAuthenticodeSignature } from '@core/security/authenticode';
import { computeFileSha256 } from '@core/security/verified-staging';
import { CoreDatabase } from '@core/storage/database';
import type { PnpScanRawPayload } from '@shared/types/drivers-center';
import type { SystemInfo } from '@shared/types/system';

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

describe('Etapa 2 — Garantia de que o arquivo executado é exatamente o arquivo verificado (anti-TOCTOU)', () => {
  it('DriversCenterService: bloqueia arquivo alterado após verificação, preserva pasta de backup, segue fluxo íntegro e limpa temporários em todos os desfechos', async () => {
    const dbDir = makeTempDir('coreshift-s2-dc-db-');
    const db = new CoreDatabase(join(dbDir, 'dc.sqlite'));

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

    let tamperAfterVerify = true;
    let failDownload = false;
    let installCalls = 0;
    let lastDownloadedFile = '';
    let lastBackupDir = '';

    const adapters: DriversCenterAdapters = {
      async scanPnp() {
        return payload;
      },
      async downloadOfficialFile(_url, destPath) {
        lastDownloadedFile = destPath;
        if (failDownload) {
          throw new Error('Falha simulada de rede');
        }
        writeFileSync(
          destPath,
          buildZipBuffer({
            'Netwtw08.INF': '[Version]\r\nCatalogFile=netwtw08.cat\r\n',
            'netwtw08.cat': 'conteudo-original-verificado'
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
            thumbprint: 'AABB11223344556677889900AABBCCDDEEFF0011',
            issuer: 'CN=DigiCert Trusted G4, O="DigiCert, Inc.", C=US'
          },
          expectedPublisher
        );
      },
      async exportCurrentDriver(_infName, destDir) {
        // Cria pasta de backup real e simula outro processo alterando o arquivo entre verificação e execução
        mkdirSync(destDir, { recursive: true });
        writeFileSync(join(destDir, 'oem12.inf'), 'backup-anterior', 'utf8');
        lastBackupDir = destDir;
        cleanupPaths.push(dirname(destDir));
        if (tamperAfterVerify && lastDownloadedFile) {
          writeFileSync(lastDownloadedFile, 'CONTEUDO-ADULTERADO-POR-OUTRO-PROCESSO', 'utf8');
        }
        return { exported: true, backupPath: destDir, detail: 'Backup exportado.' };
      },
      async installInfDriver() {
        installCalls += 1;
        return { exitCode: 0, stdout: 'OK', stderr: '', rebootRequired: false, keptByWindows: false };
      },
      async runOfficialInstaller() {
        installCalls += 1;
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

    // 1. Arquivo alterado entre verificação e execução -> nunca é executado
    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: offer.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();

    expect(installCalls).toBe(0);
    const failedItem = svc.getQueueState().items[0]!;
    expect(failedItem.status).toBe('failed');
    expect(failedItem.message).toContain('arquivo alterado após a verificação');
    expect(failedItem.verifiedSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(failedItem.fallbackManualUrl).toBe(offer.sourceUrl);
    // Staging removido; backup preservado!
    expect(existsSync(dirname(lastDownloadedFile))).toBe(false);
    expect(existsSync(join(lastBackupDir, 'oem12.inf'))).toBe(true);

    const ops = db.listOperations(5);
    expect(ops[0]?.summary).toContain('arquivo alterado após a verificação');

    // 2. Arquivo íntegro segue o fluxo normal e também remove staging preservando backup
    tamperAfterVerify = false;
    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: offer.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();

    expect(installCalls).toBe(1);
    expect(existsSync(dirname(lastDownloadedFile))).toBe(false);
    expect(existsSync(join(lastBackupDir, 'oem12.inf'))).toBe(true);

    // 3. Falha no download também remove o diretório temporário de staging
    failDownload = true;
    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: offer.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();
    expect(svc.getQueueState().items[0]?.status).toBe('failed');
    expect(existsSync(dirname(lastDownloadedFile))).toBe(false);

    db.close();
  });

  it('GpuDriversService: bloqueia instalador alterado após verificação, permite arquivo íntegro e limpa temporários em todos os desfechos', async () => {
    const dbDir = makeTempDir('coreshift-s2-gpu-db-');
    const db = new CoreDatabase(join(dbDir, 'gpu.sqlite'));

    const sysInfo = {
      os: {
        caption: 'Windows 11 Pro',
        version: '10.0.22631',
        build: '22631',
        arch: 'x64',
        hostname: 'TEST-PC',
        uptimeSec: 1200,
        isAdmin: false
      },
      board: {
        manufacturer: 'ASUSTeK COMPUTER INC.',
        model: 'TUF GAMING B550',
        biosVersion: '1.0',
        biosDate: null,
        firmwareType: 'UEFI',
        chassis: 'desktop',
        hasBattery: false
      },
      gpus: [
        {
          name: 'NVIDIA GeForce RTX 4080',
          vendor: 'NVIDIA',
          vramBytes: 16 * 1024 ** 3,
          driverVersion: '32.0.15.6636',
          driverDate: '2024-10-01',
          pnpDeviceId: 'PCI\\VEN_10DE&DEV_2704&SUBSYS_00000000&REV_A1\\4&1',
          status: 'OK'
        }
      ],
      volumes: []
    } as unknown as SystemInfo;

    const pkg: OfficialPackageDescriptor = {
      offerId: 'nv-572.16',
      title: 'NVIDIA Game Ready 572.16',
      version: '572.16',
      releaseDate: '2025-01-30',
      packageType: 'driver-only',
      branch: 'recommended',
      downloadUrl:
        'https://us.download.nvidia.com/Windows/572.16/572.16-desktop-win10-win11-64bit-international-dch-whql.exe',
      officialPageUrl: 'https://www.nvidia.com/Download/index.aspx',
      expectedPublisher: 'NVIDIA Corporation',
      expectedSha256: null, // Mesmo sem hash do fabricante, o SHA-256 deve ser calculado e revalidado
      installerArgs: [],
      sourceLabel: 'NVIDIA Oficial'
    };

    const feed: GpuDriverFeedProvider = {
      async lookup() {
        return {
          driverPackage: pkg,
          appPackage: null,
          manualFallbackUrl: pkg.officialPageUrl
        };
      }
    };

    let tamperAfterVerify = true;
    let installerCalls = 0;
    let lastDownloadedFile = '';

    const adapters: GpuInstallerAdapters = {
      async detectSoftware() {
        const empty = { installed: false, name: null, version: null, executablePath: null };
        return { amd: empty, nvidia: empty };
      },
      async downloadOfficialFile(_url, destPath) {
        lastDownloadedFile = destPath;
        writeFileSync(destPath, 'instalador-nvidia-integro', 'utf8');
      },
      computeSha256(filePath) {
        return computeFileSha256(filePath);
      },
      async verifySignature(filePath, expectedPublisher) {
        const res = evaluateAuthenticodeSignature(
          {
            status: 'Valid',
            signerSubject: 'CN=NVIDIA Corporation, O=NVIDIA Corporation, C=US',
            thumbprint: 'CAFE111122223333444455556666777788889999',
            issuer: 'CN=DigiCert Trusted G4, O="DigiCert, Inc.", C=US'
          },
          expectedPublisher
        );
        if (tamperAfterVerify) {
          // Simula troca maliciosa logo após a verificação Authenticode
          writeFileSync(filePath, 'BINARIO-TROCADO-APOS-VERIFICACAO', 'utf8');
        }
        return res;
      },
      async runInteractiveInstaller() {
        installerCalls += 1;
        return { exitCode: 3010 };
      },
      async openExternalUrl() {},
      async launchLocalApp() {}
    };

    const svc = new GpuDriversService({ getSystemInfo: async () => sysInfo }, db, adapters, feed);
    const status = await svc.getStatus(true);
    const gpu = status.gpus[0]!;
    const offer = gpu.offers.find((o) => o.offerId === 'nv-572.16')!;

    // 1. Arquivo adulterado entre verificação e execução -> bloqueado, nunca executado, staging removido
    await svc.startOffer(gpu.gpuId, offer.offerId, true);
    await svc.waitForIdle();

    expect(installerCalls).toBe(0);
    const failedJob = svc.getJobState();
    expect(failedJob.status).toBe('failed');
    expect(failedJob.message).toContain('arquivo alterado após a verificação');
    expect(failedJob.verifiedSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(failedJob.officialFallbackUrl).toBe(pkg.officialPageUrl);
    expect(existsSync(dirname(lastDownloadedFile))).toBe(false);

    // 2. Arquivo íntegro -> executa normalmente e remove staging
    tamperAfterVerify = false;
    await svc.startOffer(gpu.gpuId, offer.offerId, true);
    await svc.waitForIdle();

    expect(installerCalls).toBe(1);
    expect(svc.getJobState().status).toBe('reboot-required');
    expect(existsSync(dirname(lastDownloadedFile))).toBe(false);

    db.close();
  });
});
