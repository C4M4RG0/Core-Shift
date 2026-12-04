import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoreDatabase } from '@core/storage/database';
import {
  AMD_SUPPORT_URL,
  compareNormalizedVersions,
  normalizeNvidiaDriverVersion,
  NVIDIA_APP_URL,
  NVIDIA_DRIVERS_URL,
  parsePciHardwareIds,
  type GpuDriverFeedProvider,
  type OfficialFeedLookupResult
} from '@core/gpu-drivers/compatibility';
import {
  GpuDriversService,
  isOfficialGpuDownloadUrl,
  type GpuInstallerAdapters
} from '@core/gpu-drivers/gpu-drivers-service';
import type { BoardInfo, GpuInfo, OsInfo, SystemInfo } from '@shared/types/system';

const BASE_OS: OsInfo = {
  caption: 'Windows 11 Pro',
  editionId: 'Professional',
  displayVersion: '24H2',
  build: 26100,
  ubr: 1,
  architecture: '64-bit',
  isWindows11: true,
  isLtsc: false,
  installDate: null,
  lastBoot: null,
  computerName: 'TEST-PC',
  userIsAdmin: false
};

const DESKTOP_BOARD: BoardInfo = {
  systemManufacturer: 'Custom Built',
  systemModel: 'Desktop',
  boardManufacturer: 'ASRock',
  boardProduct: 'B650',
  biosVendor: 'AMI',
  biosVersion: '1.0',
  biosDate: null,
  firmwareType: 'UEFI',
  chassis: 'desktop',
  hasBattery: false
};

function makeSystemInfo(gpus: GpuInfo[], board: BoardInfo = DESKTOP_BOARD): SystemInfo {
  return {
    os: BASE_OS,
    cpu: {
      name: 'Test CPU',
      manufacturer: 'AMD',
      cores: 8,
      threads: 16,
      baseClockMHz: 3800,
      maxClockMHz: 5000,
      l2CacheKB: null,
      l3CacheKB: null,
      socket: null,
      virtualizationEnabled: true
    },
    gpus,
    board,
    memory: { totalBytes: 32 * 1024 ** 3, modules: [], slotsTotal: 4 },
    disks: [],
    volumes: [],
    displays: [],
    collectedAt: Date.now(),
    collectionMs: 10,
    warnings: []
  };
}

describe('Aba Drivers de Vídeo — compatibilidade, assinatura e reinicialização pendente', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function createDb(): CoreDatabase {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coreshift-gpudrv-test-'));
    tempDirs.push(dir);
    return new CoreDatabase(path.join(dir, 'test.sqlite'));
  }

  it('normaliza IDs PCI (VEN/DEV/SUBSYS) e versões comerciais NVIDIA WDDM', () => {
    expect(parsePciHardwareIds('PCI\\VEN_10DE&DEV_2786&SUBSYS_51301462&REV_A1\\4&123')).toEqual({
      ven: '10DE',
      dev: '2786',
      subsys: '51301462',
      rev: 'A1',
      raw: 'PCI\\VEN_10DE&DEV_2786&SUBSYS_51301462&REV_A1\\4&123'
    });
    expect(normalizeNvidiaDriverVersion('32.0.15.6636')).toBe('566.36');
    expect(normalizeNvidiaDriverVersion('27.21.14.7411')).toBe('474.11');
    expect(compareNormalizedVersions('566.36', '572.16')).toBe('outdated');
    expect(compareNormalizedVersions('572.16', '572.16')).toBe('up-to-date');
    expect(compareNormalizedVersions(null, '572.16')).toBe('inconclusive');
    expect(isOfficialGpuDownloadUrl('https://drivers.amd.com/drivers/adrenalin.exe')).toBe(true);
    expect(isOfficialGpuDownloadUrl('https://us.download.nvidia.com/nvapp/setup.exe')).toBe(true);
    expect(isOfficialGpuDownloadUrl('https://evil.example.com/driver.exe')).toBe(false);
  });

  it('identifica AMD moderna com Adrenalin (driver + software) e valida assinatura + SHA-256 na instalação', async () => {
    const db = createDb();
    let currentAmdVer = '24.10.1';
    const fakeInstallerBytes = Buffer.from('fake-amd-adrenalin-installer');
    const expectedSha = crypto.createHash('sha256').update(fakeInstallerBytes).digest('hex');

    const hardware = {
      async getSystemInfo() {
        return makeSystemInfo([
          {
            name: 'AMD Radeon RX 7800 XT',
            vendor: 'AMD',
            driverVersion: '32.0.12019.1028',
            driverDate: '2024-10-15',
            vramBytes: 16 * 1024 ** 3,
            pnpDeviceId: 'PCI\\VEN_1002&DEV_747E&SUBSYS_2423148C&REV_C8\\6&1',
            status: 'OK'
          }
        ]);
      }
    };

    const feed: GpuDriverFeedProvider = {
      async lookup(): Promise<OfficialFeedLookupResult> {
        return {
          driverPackage: {
            offerId: 'amd-adrenalin-25.3.1',
            title: 'AMD Software: Adrenalin Edition 25.3.1',
            packageType: 'driver+software',
            branch: 'recommended',
            version: '25.3.1',
            releaseDate: '2025-03-06',
            sourceLabel: 'AMD Oficial',
            officialPageUrl: AMD_SUPPORT_URL,
            downloadUrl: 'https://drivers.amd.com/drivers/whql-amd-software-adrenalin-25.3.1.exe',
            expectedSha256: expectedSha,
            expectedPublisher: 'Advanced Micro Devices, Inc.',
            installerArgs: []
          },
          appPackage: null,
          manualFallbackUrl: AMD_SUPPORT_URL
        };
      }
    };

    const adapters: GpuInstallerAdapters = {
      async detectSoftware() {
        return {
          amd: {
            installed: true,
            name: 'AMD Software: Adrenalin Edition',
            version: currentAmdVer,
            executablePath: 'C:\\Program Files\\AMD\\CNext\\CNext\\RadeonSoftware.exe'
          },
          nvidia: { installed: false, name: null, version: null, executablePath: null }
        };
      },
      async downloadOfficialFile(_url, destPath, onProgress) {
        onProgress?.(50);
        fs.writeFileSync(destPath, fakeInstallerBytes);
        onProgress?.(100);
      },
      async verifySignature() {
        return { valid: true, status: 'Valid', signerSubject: 'CN=Advanced Micro Devices, Inc.' };
      },
      async runInteractiveInstaller() {
        currentAmdVer = '25.3.1';
        return { exitCode: 0 };
      },
      async openExternalUrl() {},
      async launchLocalApp() {}
    };

    const svc = new GpuDriversService(hardware, db, adapters, feed);
    const status = await svc.getStatus();
    expect(status.gpus[0]?.decision).toBe('amd-adrenalin-supported');
    expect(status.gpus[0]?.offers[0]?.packageType).toBe('driver+software');

    await svc.startOffer(status.gpus[0]!.gpuId, 'amd-adrenalin-25.3.1', true);
    await svc.waitForIdle();
    expect(svc.getJobState().status).toBe('confirmed');
    db.close();
  });

  it('trata NVIDIA moderna com NVIDIA App (separando app e driver) e driver já atualizado', async () => {
    const db = createDb();
    let nvAppInstalled = true;
    let nvDriverWin = '32.0.15.6636'; // 566.36

    const hardware = {
      async getSystemInfo() {
        return makeSystemInfo([
          {
            name: 'NVIDIA GeForce RTX 4070',
            vendor: 'NVIDIA',
            driverVersion: nvDriverWin,
            driverDate: '2024-12-01',
            vramBytes: 12 * 1024 ** 3,
            pnpDeviceId: 'PCI\\VEN_10DE&DEV_2786&SUBSYS_51301462&REV_A1\\4&1',
            status: 'OK'
          }
        ]);
      }
    };

    const feed: GpuDriverFeedProvider = {
      async lookup(): Promise<OfficialFeedLookupResult> {
        return {
          driverPackage: {
            offerId: 'nv-572.16',
            title: 'NVIDIA GeForce Game Ready 572.16',
            packageType: 'driver-only',
            branch: 'game-ready',
            version: '572.16',
            releaseDate: '2025-01-30',
            sourceLabel: 'NVIDIA Oficial',
            officialPageUrl: NVIDIA_DRIVERS_URL,
            downloadUrl: 'https://us.download.nvidia.com/Windows/572.16/setup.exe',
            expectedSha256: null,
            expectedPublisher: 'NVIDIA Corporation',
            installerArgs: []
          },
          appPackage: {
            offerId: 'nv-app-install',
            title: 'Instalar NVIDIA App',
            packageType: 'software-only',
            branch: 'recommended',
            version: '11.0.2',
            releaseDate: '2025-01-30',
            sourceLabel: 'NVIDIA Oficial',
            officialPageUrl: NVIDIA_APP_URL,
            downloadUrl: 'https://us.download.nvidia.com/nvapp/client/11.0.2/NVIDIA_app.exe',
            expectedSha256: null,
            expectedPublisher: 'NVIDIA Corporation',
            installerArgs: []
          },
          manualFallbackUrl: NVIDIA_DRIVERS_URL
        };
      }
    };

    const launched: string[] = [];
    const adapters: GpuInstallerAdapters = {
      async detectSoftware() {
        return {
          amd: { installed: false, name: null, version: null, executablePath: null },
          nvidia: {
            installed: nvAppInstalled,
            name: nvAppInstalled ? 'NVIDIA App' : null,
            version: nvAppInstalled ? '11.0.1' : null,
            executablePath: nvAppInstalled
              ? 'C:\\Program Files\\NVIDIA Corporation\\NVIDIA App\\CEF\\NVIDIA App.exe'
              : null
          }
        };
      },
      async downloadOfficialFile() {},
      async verifySignature() {
        return { valid: true, status: 'Valid', signerSubject: 'CN=NVIDIA Corporation' };
      },
      async runInteractiveInstaller() {
        return { exitCode: 0 };
      },
      async openExternalUrl() {},
      async launchLocalApp(exe) {
        launched.push(exe);
      }
    };

    const svc = new GpuDriversService(hardware, db, adapters, feed);
    const rep1 = await svc.getStatus();
    expect(rep1.gpus[0]?.decision).toBe('nvidia-app-supported');
    expect(rep1.gpus[0]?.offers.some((o) => o.kind === 'open-nvidia-app')).toBe(true);

    // Abrir NVIDIA App
    const openOffer = rep1.gpus[0]!.offers.find((o) => o.kind === 'open-nvidia-app')!;
    await svc.startOffer(rep1.gpus[0]!.gpuId, openOffer.offerId, true);
    expect(launched).toHaveLength(1);

    // Driver já atualizado (572.16) mas NVIDIA App ausente => up-to-date mantendo opção de instalar app
    nvDriverWin = '32.0.15.7216';
    nvAppInstalled = false;
    const rep2 = await svc.getStatus(true);
    expect(rep2.gpus[0]?.decision).toBe('up-to-date');
    expect(rep2.gpus[0]?.offers.map((o) => o.offerId)).toEqual(['nv-app-install']);
    db.close();
  });

  it('oferece somente driver legado para placas antigas AMD e NVIDIA, OEM em notebook híbrido e fallback em modelo ambíguo', async () => {
    const db = createDb();
    const notebookBoard: BoardInfo = {
      ...DESKTOP_BOARD,
      systemManufacturer: 'Dell Inc.',
      chassis: 'notebook',
      hasBattery: true
    };

    const adapters: GpuInstallerAdapters = {
      async detectSoftware() {
        return {
          amd: { installed: false, name: null, version: null, executablePath: null },
          nvidia: { installed: false, name: null, version: null, executablePath: null }
        };
      },
      async downloadOfficialFile() {},
      async verifySignature() {
        return { valid: true, status: 'Valid', signerSubject: null };
      },
      async runInteractiveInstaller() {
        return { exitCode: 0 };
      },
      async openExternalUrl() {},
      async launchLocalApp() {}
    };

    // 1. Placas antigas (AMD RX 580 + NVIDIA GTX 750 Ti) + modelo ambíguo em desktop
    const svcLegacy = new GpuDriversService(
      {
        async getSystemInfo() {
          return makeSystemInfo([
            {
              name: 'AMD Radeon RX 580 Series',
              vendor: 'AMD',
              driverVersion: '31.0.21912.14',
              driverDate: null,
              vramBytes: 8 * 1024 ** 3,
              pnpDeviceId: 'PCI\\VEN_1002&DEV_67DF&SUBSYS_00000000&REV_E7\\4&1',
              status: 'OK'
            },
            {
              name: 'NVIDIA GeForce GTX 750 Ti',
              vendor: 'NVIDIA',
              driverVersion: '30.0.14.7411',
              driverDate: null,
              vramBytes: 2 * 1024 ** 3,
              pnpDeviceId: 'PCI\\VEN_10DE&DEV_1380&SUBSYS_00000000&REV_A2\\4&2',
              status: 'OK'
            },
            {
              name: 'AMD Custom Engineering Display',
              vendor: 'AMD',
              driverVersion: '31.0.0.1',
              driverDate: null,
              vramBytes: null,
              pnpDeviceId: 'PCI\\VEN_1002&DEV_9999&SUBSYS_00000000&REV_00\\4&3',
              status: 'OK'
            }
          ]);
        }
      },
      db,
      adapters
    );

    const legacyRep = await svcLegacy.getStatus();
    expect(legacyRep.gpus[0]?.decision).toBe('legacy-driver-only');
    expect(legacyRep.gpus[1]?.decision).toBe('legacy-driver-only');
    expect(legacyRep.gpus[2]?.decision).toBe('ambiguous');

    // 2. Notebook híbrido OEM Dell (Intel UHD + RTX 4060 Laptop)
    const svcOem = new GpuDriversService(
      {
        async getSystemInfo() {
          return makeSystemInfo(
            [
              {
                name: 'Intel(R) UHD Graphics',
                vendor: 'Intel',
                driverVersion: '31.0.101.5000',
                driverDate: null,
                vramBytes: null,
                pnpDeviceId: 'PCI\\VEN_8086&DEV_A7A0&SUBSYS_0B191028&REV_04\\3&1',
                status: 'OK'
              },
              {
                name: 'NVIDIA GeForce RTX 4060 Laptop GPU',
                vendor: 'NVIDIA',
                driverVersion: '32.0.15.6636',
                driverDate: null,
                vramBytes: 8 * 1024 ** 3,
                pnpDeviceId: 'PCI\\VEN_10DE&DEV_28A0&SUBSYS_0B191028&REV_A1\\4&1',
                status: 'OK'
              }
            ],
            notebookBoard
          );
        }
      },
      db,
      adapters
    );

    const oemRep = await svcOem.getStatus();
    expect(oemRep.isHybridSystem).toBe(true);
    expect(oemRep.gpus[0]?.decision).toBe('unsupported-vendor');
    expect(oemRep.gpus[1]?.decision).toBe('oem-or-pro-required');
    db.close();
  });

  it('bloqueia instalador sem assinatura Authenticode válida e reconcilia atualização pendente após reinicialização', async () => {
    const db = createDb();
    let driverVer = '32.0.15.6636';
    let sigValid = false;
    let installerRan = false;

    const hardware = {
      async getSystemInfo() {
        return makeSystemInfo([
          {
            name: 'NVIDIA GeForce RTX 4080',
            vendor: 'NVIDIA',
            driverVersion: driverVer,
            driverDate: null,
            vramBytes: 16 * 1024 ** 3,
            pnpDeviceId: 'PCI\\VEN_10DE&DEV_2704&SUBSYS_00000000&REV_A1\\4&1',
            status: 'OK'
          }
        ]);
      }
    };

    const feed: GpuDriverFeedProvider = {
      async lookup(): Promise<OfficialFeedLookupResult> {
        return {
          driverPackage: {
            offerId: 'nv-572.16',
            title: 'NVIDIA Game Ready 572.16',
            packageType: 'driver-only',
            branch: 'game-ready',
            version: '572.16',
            releaseDate: '2025-01-30',
            sourceLabel: 'NVIDIA Oficial',
            officialPageUrl: NVIDIA_DRIVERS_URL,
            downloadUrl: 'https://us.download.nvidia.com/Windows/572.16/setup.exe',
            expectedSha256: null,
            expectedPublisher: 'NVIDIA Corporation',
            installerArgs: []
          },
          appPackage: null,
          manualFallbackUrl: NVIDIA_DRIVERS_URL
        };
      }
    };

    const adapters: GpuInstallerAdapters = {
      async detectSoftware() {
        return {
          amd: { installed: false, name: null, version: null, executablePath: null },
          nvidia: { installed: false, name: null, version: null, executablePath: null }
        };
      },
      async downloadOfficialFile(_url, destPath) {
        fs.writeFileSync(destPath, Buffer.from('installer-payload'));
      },
      async verifySignature() {
        return sigValid
          ? { valid: true, status: 'Valid', signerSubject: 'CN=NVIDIA Corporation' }
          : { valid: false, status: 'NotSigned', signerSubject: null };
      },
      async runInteractiveInstaller() {
        installerRan = true;
        return { exitCode: 3010 }; // Reinicialização necessária
      },
      async openExternalUrl() {},
      async launchLocalApp() {}
    };

    const svc = new GpuDriversService(hardware, db, adapters, feed);
    const st1 = await svc.getStatus();

    // 1. Assinatura inválida => falha antes de executar o instalador
    await svc.startOffer(st1.gpus[0]!.gpuId, 'nv-572.16', true);
    await svc.waitForIdle();
    expect(installerRan).toBe(false);
    expect(svc.getJobState().status).toBe('failed');
    expect(svc.getJobState().message).toMatch(/SIGNATURE_INVALID/);

    // 2. Assinatura válida + código 3010 => grava pendência de reinicialização no SQLite v7
    sigValid = true;
    await svc.startOffer(st1.gpus[0]!.gpuId, 'nv-572.16', true);
    await svc.waitForIdle();
    expect(installerRan).toBe(true);
    expect(svc.getJobState().status).toBe('reboot-required');
    expect(db.listPendingGpuUpdates()[0]?.status).toBe('pending-reboot');

    // 3. Simula reabertura após reinicialização com a nova versão 572.16 instalada
    driverVer = '32.0.15.7216';
    const stAfterReboot = await svc.getStatus(true);
    expect(stAfterReboot.pendingUpdates[0]?.status).toBe('confirmed');
    db.close();
  });
});
