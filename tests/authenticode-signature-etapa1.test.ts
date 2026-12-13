import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  evaluateAuthenticodeSignature,
  extractOrganizationFromDn,
  parseDistinguishedName
} from '@core/security/authenticode';
import { CoreDatabase } from '@core/storage/database';
import {
  DriversCenterService,
  type DriversCenterAdapters
} from '@core/drivers-center/drivers-center-service';
import { buildZipBuffer } from '@core/drivers-center/inf-package';
import type { MotherboardComponentPackage } from '@core/drivers-center/motherboard-catalog';
import type { PnpScanRawPayload } from '@shared/types/drivers-center';
import {
  GpuDriversService,
  type GpuInstallerAdapters
} from '@core/gpu-drivers/gpu-drivers-service';
import type { GpuDriverFeedProvider, OfficialPackageDescriptor } from '@core/gpu-drivers/compatibility';
import type { SystemInfo } from '@shared/types/system';

const tempRoots: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('Etapa 1 — Validação exata do publicador (O=) na assinatura Authenticode', () => {
  it('aceita Subject legítimo da NVIDIA e AMD com aspas ou vírgula escapada; rejeita spoofing, CN sem O, Subject vazio e status != Valid', () => {
    const validIssuer = 'CN=DigiCert Trusted G4 Code Signing RSA4096 SHA384 2021 CA1, O="DigiCert, Inc.", C=US';
    const validThumb = 'A1B2C3D4E5F60718293A4B5C6D7E8F9011223344';

    // 1. Subject legítimo da NVIDIA aceito (inclusive case-insensitive e espaços nas pontas)
    const nvOk = evaluateAuthenticodeSignature(
      {
        status: 'Valid',
        signerSubject: 'CN=NVIDIA Corporation, O=NVIDIA Corporation, L=Santa Clara, S=California, C=US',
        thumbprint: validThumb,
        issuer: validIssuer
      },
      '  nvidia corporation  '
    );
    expect(nvOk.valid).toBe(true);
    expect(nvOk.organization).toBe('NVIDIA Corporation');
    expect(nvOk.thumbprint).toBe(validThumb);
    expect(nvOk.issuer).toBe(validIssuer);

    // 2. O=NVIDIA Corporation Fake LLC rejeitado (bloqueia substring match)
    const nvFake = evaluateAuthenticodeSignature(
      {
        status: 'Valid',
        signerSubject: 'CN=Fake, O=NVIDIA Corporation Fake LLC, C=US',
        thumbprint: validThumb,
        issuer: validIssuer
      },
      'NVIDIA Corporation'
    );
    expect(nvFake.valid).toBe(false);
    expect(nvFake.organization).toBe('NVIDIA Corporation Fake LLC');

    // 3. CN=NVIDIA Corporation, O=Evil Inc rejeitado (CN não substitui O)
    const cnSpoof = evaluateAuthenticodeSignature(
      {
        status: 'Valid',
        signerSubject: 'CN=NVIDIA Corporation, O=Evil Inc, C=US',
        thumbprint: validThumb,
        issuer: validIssuer
      },
      'NVIDIA Corporation'
    );
    expect(cnSpoof.valid).toBe(false);
    expect(cnSpoof.organization).toBe('Evil Inc');

    // CN sozinho sem atributo O= também é rejeitado
    const cnOnly = evaluateAuthenticodeSignature(
      {
        status: 'Valid',
        signerSubject: 'CN=NVIDIA Corporation, C=US',
        thumbprint: validThumb,
        issuer: validIssuer
      },
      'NVIDIA Corporation'
    );
    expect(cnOnly.valid).toBe(false);
    expect(cnOnly.organization).toBeNull();

    // 4. O="Advanced Micro Devices, Inc." (entre aspas) aceito
    const amdQuoted = evaluateAuthenticodeSignature(
      {
        status: 'Valid',
        signerSubject:
          'CN="Advanced Micro Devices, Inc.", O="Advanced Micro Devices, Inc.", L=Santa Clara, S=California, C=US',
        thumbprint: validThumb,
        issuer: validIssuer
      },
      'Advanced Micro Devices, Inc.'
    );
    expect(amdQuoted.valid).toBe(true);
    expect(amdQuoted.organization).toBe('Advanced Micro Devices, Inc.');

    // Vírgula escapada com barra invertida (\,) também funciona
    const amdEscaped = evaluateAuthenticodeSignature(
      {
        status: 'Valid',
        signerSubject: 'CN=AMD, O=Advanced Micro Devices\\, Inc., C=US',
        thumbprint: validThumb,
        issuer: validIssuer
      },
      'Advanced Micro Devices, Inc.'
    );
    expect(amdEscaped.valid).toBe(true);
    expect(amdEscaped.organization).toBe('Advanced Micro Devices, Inc.');

    // 5. Subject ausente ou vazio rejeitado
    expect(
      evaluateAuthenticodeSignature({ status: 'Valid', signerSubject: null }, 'NVIDIA Corporation').valid
    ).toBe(false);
    expect(
      evaluateAuthenticodeSignature({ status: 'Valid', signerSubject: '   ' }, 'NVIDIA Corporation').valid
    ).toBe(false);

    // 6. Status diferente de Valid rejeitado mesmo com O= exato
    for (const badStatus of ['NotSigned', 'HashMismatch', 'UnknownError', 'FileNotFound']) {
      const res = evaluateAuthenticodeSignature(
        {
          status: badStatus,
          signerSubject: 'CN=NVIDIA Corporation, O=NVIDIA Corporation, C=US',
          thumbprint: validThumb,
          issuer: validIssuer
        },
        'NVIDIA Corporation'
      );
      expect(res.valid).toBe(false);
      expect(res.status).toBe(badStatus);
    }

    // Parse direto de DN com aspas e escapes
    const parsed = parseDistinguishedName('CN="Test, User", O="Advanced Micro Devices, Inc.", C=US');
    expect(parsed.get('O')).toEqual(['Advanced Micro Devices, Inc.']);
    expect(extractOrganizationFromDn('CN=OnlyCN')).toBeNull();
  });

  it('verify-signature.ps1 exporta o emissor (issuer) e ambos os serviços usam a função compartilhada sem duplicação', () => {
    const ps1 = readFileSync(join(process.cwd(), 'scripts', 'powershell', 'verify-signature.ps1'), 'utf8');
    expect(ps1).toContain('SignerCertificate.Issuer');
    expect(ps1).toMatch(/issuer\s*=/);

    const gpuSrc = readFileSync(
      join(process.cwd(), 'src', 'core', 'gpu-drivers', 'gpu-drivers-service.ts'),
      'utf8'
    );
    const centerSrc = readFileSync(
      join(process.cwd(), 'src', 'core', 'drivers-center', 'drivers-center-service.ts'),
      'utf8'
    );
    expect(gpuSrc).toContain('verifyFileAuthenticode');
    expect(centerSrc).toContain('verifyFileAuthenticode');
    expect(gpuSrc).not.toContain('signerSubject.toLowerCase().includes');
    expect(centerSrc).not.toContain('signerSubject.toLowerCase().includes');
  });

  it('GpuDriversService rejeita publicador forjado e registra thumbprint e emissor no histórico tanto para rejeitados quanto aceitos', async () => {
    const dbDir = makeTempDir('coreshift-s1-gpu-db-');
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
      expectedSha256: null,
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

    let installerCalled = 0;
    let currentPayload = {
      status: 'Valid',
      signerSubject: 'CN=NVIDIA Corporation, O=Evil Inc, C=US',
      thumbprint: 'DEAD0000BEEF1111222233334444555566667777',
      issuer: 'CN=Rogue CA, O=Evil Root, C=US'
    };

    const adapters: GpuInstallerAdapters = {
      async detectSoftware() {
        const empty = { installed: false, name: null, version: null, executablePath: null };
        return { amd: empty, nvidia: empty };
      },
      async downloadOfficialFile(_url, destPath) {
        writeFileSync(destPath, 'fake-installer-bytes', 'utf8');
      },
      async verifySignature(_filePath, expectedPublisher) {
        return evaluateAuthenticodeSignature(currentPayload, expectedPublisher);
      },
      async runInteractiveInstaller() {
        installerCalled += 1;
        return { exitCode: 3010 };
      },
      async openExternalUrl() {},
      async launchLocalApp() {}
    };

    const svc = new GpuDriversService({ getSystemInfo: async () => sysInfo }, db, adapters, feed);
    const status = await svc.getStatus(true);
    const gpu = status.gpus[0]!;
    const offer = gpu.offers.find((o) => o.offerId === 'nv-572.16')!;
    expect(offer).toBeTruthy();

    // 1. Rejeita assinatura com CN=NVIDIA Corporation, O=Evil Inc
    await svc.startOffer(gpu.gpuId, offer.offerId, true);
    await svc.waitForIdle();
    expect(installerCalled).toBe(0);
    expect(svc.getJobState().status).toBe('failed');
    expect(svc.getJobState().officialFallbackUrl).toBe(pkg.officialPageUrl);

    let ops = db.listOperations(10);
    expect(ops[0]?.summary).toContain('DEAD0000BEEF1111222233334444555566667777');
    expect(ops[0]?.summary).toContain('CN=Rogue CA, O=Evil Root, C=US');

    // 2. Aceita assinatura legítima e registra thumbprint e emissor no histórico
    currentPayload = {
      status: 'Valid',
      signerSubject: 'CN=NVIDIA Corporation, O=NVIDIA Corporation, L=Santa Clara, S=California, C=US',
      thumbprint: 'CAFE111122223333444455556666777788889999',
      issuer: 'CN=DigiCert Trusted G4 Code Signing RSA4096 SHA384 2021 CA1, O="DigiCert, Inc.", C=US'
    };
    await svc.startOffer(gpu.gpuId, offer.offerId, true);
    await svc.waitForIdle();
    expect(installerCalled).toBe(1);
    expect(svc.getJobState().status).toBe('reboot-required');

    ops = db.listOperations(10);
    expect(ops[0]?.summary).toContain('CAFE111122223333444455556666777788889999');
    expect(ops[0]?.summary).toContain('DigiCert Trusted G4 Code Signing');

    db.close();
  });

  it('DriversCenterService rejeita publicador forjado e registra thumbprint e emissor no histórico para rejeitados e aceitos', async () => {
    const dbDir = makeTempDir('coreshift-s1-dc-db-');
    const db = new CoreDatabase(join(dbDir, 'dc.sqlite'));

    const customCatalog: MotherboardComponentPackage[] = [
      {
        offerId: 'intel-lan-29.3',
        category: 'ethernet',
        title: 'Intel Ethernet I225-V 2.1.4.3',
        ven: '8086',
        devs: ['15F3'],
        sourceLabel: 'Intel Oficial',
        sourceUrl: 'https://www.intel.com/content/www/us/en/download-center/home.html',
        delivery: 'assisted-exe',
        downloadUrl: 'https://downloadmirror.intel.com/812345/Wired_driver_29.3_x64.exe',
        expectedPublisher: 'Intel Corporation',
        expectedSha256: null,
        proposedVersion: '2.1.4.3',
        minWindowsBuild: 19041,
        supportedArch: ['x64'],
        requiresReboot: false
      }
    ];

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

    let installerRuns = 0;
    let currentPayload = {
      status: 'Valid',
      signerSubject: 'CN=Intel Corporation, O=Intel Corporation Fake LLC, C=US',
      thumbprint: 'BAD0111122223333444455556666777788889999',
      issuer: 'CN=Untrusted Issuer, O=Fake CA, C=US'
    };

    const adapters: DriversCenterAdapters = {
      async scanPnp() {
        return payload;
      },
      async downloadOfficialFile(_url, destPath) {
        writeFileSync(
          destPath,
          buildZipBuffer({
            'Netwtw08.INF': '[Version]\r\nCatalogFile=netwtw08.cat\r\n',
            'netwtw08.cat': 'mock-signed-catalog'
          })
        );
      },
      async computeSha256() {
        return 'a'.repeat(64);
      },
      async verifySignature(_filePath, expectedPublisher) {
        return evaluateAuthenticodeSignature(currentPayload, expectedPublisher);
      },
      async exportCurrentDriver() {
        return { exported: true, backupPath: 'C:\\backup\\oem12', detail: 'OK' };
      },
      async installInfDriver() {
        installerRuns += 1;
        return { exitCode: 0, stdout: 'OK', stderr: '', rebootRequired: false, keptByWindows: false };
      },
      async runOfficialInstaller() {
        installerRuns += 1;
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
    expect(offer).toBeTruthy();

    // 1. Rejeita O=Intel Corporation Fake LLC e grava thumbprint + emissor no histórico
    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: offer.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();
    expect(installerRuns).toBe(0);
    expect(svc.getQueueState().items[0]?.status).toBe('failed');
    expect(svc.getQueueState().items[0]?.fallbackManualUrl).toBe(offer.sourceUrl);

    let ops = db.listOperations(10);
    expect(ops[0]?.summary).toContain('BAD0111122223333444455556666777788889999');
    expect(ops[0]?.summary).toContain('CN=Untrusted Issuer, O=Fake CA, C=US');

    // 2. Aceita O=Intel Corporation exato e grava thumbprint + emissor no histórico
    currentPayload = {
      status: 'Valid',
      signerSubject: 'CN=Intel Corporation, O=Intel Corporation, L=Santa Clara, S=California, C=US',
      thumbprint: 'GOOD999988887777666655554444333322221111',
      issuer: 'CN=DigiCert Trusted G4 Code Signing RSA4096 SHA384 2021 CA1, O="DigiCert, Inc.", C=US'
    };
    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: offer.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();
    expect(installerRuns).toBe(1);

    ops = db.listOperations(10);
    expect(ops[0]?.summary).toContain('GOOD999988887777666655554444333322221111');
    expect(ops[0]?.summary).toContain('DigiCert Trusted G4 Code Signing');

    db.close();
  });
});
