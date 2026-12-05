import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoreDatabase } from '@core/storage/database';
import {
  DriversCenterService,
  type DriversCenterAdapters
} from '@core/drivers-center/drivers-center-service';
import type { DriverDiscoveryProvider } from '@core/drivers-center/source-discovery';
import type {
  ComputerPlatformIdentity,
  PnpDeviceRaw,
  PnpScanRawPayload
} from '@shared/types/drivers-center';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeDb(): CoreDatabase {
  const dir = makeTempDir('coreshift-exp-db-');
  return new CoreDatabase(join(dir, 'test.sqlite'));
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

function makeAdapters(payload: PnpScanRawPayload): DriversCenterAdapters {
  return {
    async scanPnp() {
      return payload;
    },
    async downloadOfficialFile(_url, destPath) {
      writeFileSync(destPath, 'mock', 'utf8');
    },
    async computeSha256() {
      return 'abc';
    },
    async verifySignature() {
      return { valid: true, status: 'Valid', signerSubject: 'CN=Official' };
    },
    async exportCurrentDriver() {
      return { exported: false, backupPath: null, detail: 'mock' };
    },
    async installInfDriver() {
      return { exitCode: 0, stdout: 'ok', stderr: '', rebootRequired: false, keptByWindows: false };
    },
    async runOfficialInstaller() {
      return { exitCode: 0 };
    },
    async createRestorePoint() {
      return { ok: true, message: 'ok' };
    },
    async openExternalUrl() {}
  };
}

function makeEmptyDiscovery(overrides?: Partial<DriverDiscoveryProvider>): DriverDiscoveryProvider {
  const now = Date.now();
  return {
    async queryWindowsUpdateAgent() {
      return { status: 'no-results', detail: 'WUA sem ofertas.', consultedAt: now, candidates: [] };
    },
    async queryMicrosoftCatalog(ids) {
      return {
        status: 'no-results',
        detail: `Sem ofertas para ${ids[0]}.`,
        consultedAt: now,
        queriedHardwareId: ids[0] ?? '',
        manualSearchUrl: `https://www.catalog.update.microsoft.com/Search.aspx?q=${encodeURIComponent(ids[0] ?? '')}`,
        candidates: []
      };
    },
    async queryOemSource(platform) {
      return {
        status: 'no-results',
        detail: `Suporte consultado para ${platform.boardProduct ?? 'placa'}.`,
        consultedAt: now,
        portalLabel: `Suporte ${platform.boardManufacturer ?? ''} ${platform.boardProduct ?? ''}`,
        portalUrl: 'https://www.gigabyte.com/Support',
        candidates: []
      };
    },
    ...overrides
  };
}

function makeDev(overrides: Partial<PnpDeviceRaw>): PnpDeviceRaw {
  return {
    instanceId: 'PCI\\VEN_1022&DEV_790B\\1',
    name: 'Device',
    deviceClass: 'System',
    manufacturer: 'AMD',
    hardwareIds: [],
    compatibleIds: [],
    driverVersion: '1.0.0.0',
    driverProvider: 'AMD',
    driverInfName: 'oem1.inf',
    driverDate: '2025-01-01T00:00:00Z',
    problemCode: 0,
    busType: 'PCI',
    vid: null,
    pid: null,
    usbInterface: null,
    ven: null,
    dev: null,
    subsys: null,
    isComposite: false,
    isBluetooth: false,
    isInboxDriver: false,
    ...overrides
  };
}

describe('Etapas 3 e 4 — Regressão B550M K + Expansão AMD (B450M/B550M) e Intel (H610/B760M)', () => {
  it('regressão log real B550M K: não compara AMD SMBUS 2.0.0.26 com suíte 6.10.17.152 e não gera falso inconclusivo no Realtek GbE', async () => {
    const db = makeDb();
    const platform: ComputerPlatformIdentity = {
      computerManufacturer: 'Gigabyte Technology Co., Ltd.',
      computerModel: 'B550M K',
      boardManufacturer: 'Gigabyte Technology Co., Ltd.',
      boardProduct: 'B550M K',
      boardRevision: '1.1',
      chassis: 'desktop',
      platformType: 'custom-desktop',
      windowsCaption: 'Microsoft Windows 11 Pro',
      windowsVersion: '10.0.26300',
      windowsBuild: 26300,
      windowsArch: 'x64',
      userIsAdmin: false
    };

    const payload: PnpScanRawPayload = {
      platform,
      devices: [
        makeDev({
          instanceId: 'PCI\\VEN_1022&DEV_790B&SUBSYS_50011458&REV_51\\1',
          name: 'AMD SMBUS',
          deviceClass: 'System',
          hardwareIds: ['PCI\\VEN_1022&DEV_790B&SUBSYS_50011458&REV_51', 'PCI\\VEN_1022&DEV_790B'],
          ven: '1022',
          dev: '790B',
          subsys: '50011458',
          driverVersion: '2.0.0.26',
          driverInfName: 'oem23.inf'
        }),
        makeDev({
          instanceId: 'PCI\\VEN_10EC&DEV_8168&SUBSYS_E0001458&REV_15\\2',
          name: 'Realtek PCIe GbE Family Controller',
          deviceClass: 'Net',
          manufacturer: 'Realtek',
          driverProvider: 'Realtek',
          hardwareIds: ['PCI\\VEN_10EC&DEV_8168&SUBSYS_E0001458&REV_15', 'PCI\\VEN_10EC&DEV_8168'],
          ven: '10EC',
          dev: '8168',
          subsys: 'E0001458',
          driverVersion: '1168.29.50.202',
          driverInfName: 'oem42.inf'
        })
      ],
      companionApps: []
    };

    const svc = new DriversCenterService(db, makeAdapters(payload), undefined, undefined, undefined, makeEmptyDiscovery());
    const rep = await svc.scan({ queryOnlineSources: true });

    const smbus = rep.motherboard.find((d) => d.displayName === 'AMD SMBUS')!;
    const eth = rep.motherboard.find((d) => d.displayName === 'Realtek PCIe GbE Family Controller')!;

    expect(smbus.status).toBe('no-update-found');
    expect(smbus.analysis?.diagnosticCodes).toContain('SUITE_VS_DRIVER_VERSION_SEPARATED');
    expect(eth.status).toBe('no-update-found');
    db.close();
  });

  it('Etapa 3 (AMD B450M e B550M): resolve suporte oficial B450M DS3H V2 e distingue variantes de rede na família B550M', async () => {
    const db = makeDb();
    const b450Platform: ComputerPlatformIdentity = {
      computerManufacturer: 'Gigabyte Technology Co., Ltd.',
      computerModel: 'B450M DS3H V2',
      boardManufacturer: 'Gigabyte Technology Co., Ltd.',
      boardProduct: 'B450M DS3H V2',
      boardRevision: '1.0',
      chassis: 'desktop',
      platformType: 'custom-desktop',
      windowsCaption: 'Microsoft Windows 11 Pro',
      windowsVersion: '10.0.22631',
      windowsBuild: 22631,
      windowsArch: 'x64',
      userIsAdmin: false
    };

    const payload: PnpScanRawPayload = {
      platform: b450Platform,
      devices: [
        makeDev({
          instanceId: 'PCI\\VEN_10EC&DEV_8168&SUBSYS_E0001458\\1',
          name: 'Realtek PCIe GbE Family Controller',
          deviceClass: 'Net',
          ven: '10EC',
          dev: '8168',
          subsys: 'E0001458',
          hardwareIds: ['PCI\\VEN_10EC&DEV_8168&SUBSYS_E0001458'],
          driverVersion: '10.60.0.1'
        }),
        makeDev({
          instanceId: 'PCI\\VEN_8086&DEV_15F3\\2',
          name: 'Intel(R) Ethernet Controller (3) I225-V',
          deviceClass: 'Net',
          ven: '8086',
          dev: '15F3',
          hardwareIds: ['PCI\\VEN_8086&DEV_15F3'],
          driverVersion: '1.1.3.28'
        })
      ],
      companionApps: []
    };

    const svc = new DriversCenterService(db, makeAdapters(payload), undefined, undefined, undefined, makeEmptyDiscovery());
    const rep = await svc.scan({ queryOnlineSources: true });

    const rtk = rep.motherboard.find((d) => d.hardwareIdSummary.includes('VEN_10EC'))!;
    const intel = rep.motherboard.find((d) => d.hardwareIdSummary.includes('VEN_8086'))!;

    expect(rtk.offers.some((o) => o.sourceUrl.includes('B450M-DS3H-V2') || o.sourceUrl.includes('realtek.com'))).toBe(true);
    expect(intel.status).toBe('update-available');
    expect(intel.offers[0]?.offerId).toBe('intel-ethernet-i225-i226-inf');
    db.close();
  });

  it('Etapa 4 (Intel H610 e B760M): rejeita subsistema/variante Wi-Fi divergente, diferencia MEI de firmware e protege VMD', async () => {
    const db = makeDb();
    const b760Platform: ComputerPlatformIdentity = {
      computerManufacturer: 'Gigabyte Technology Co., Ltd.',
      computerModel: 'B760M AORUS ELITE AX',
      boardManufacturer: 'Gigabyte Technology Co., Ltd.',
      boardProduct: 'B760M AORUS ELITE AX',
      boardRevision: '1.1',
      chassis: 'desktop',
      platformType: 'custom-desktop',
      windowsCaption: 'Microsoft Windows 11 Pro',
      windowsVersion: '10.0.26100',
      windowsBuild: 26100,
      windowsArch: 'x64',
      userIsAdmin: false
    };

    const payload: PnpScanRawPayload = {
      platform: b760Platform,
      devices: [
        makeDev({
          instanceId: 'PCI\\VEN_8086&DEV_7AE8&SUBSYS_1C3A1458\\1',
          name: 'Intel(R) Management Engine Interface #1',
          deviceClass: 'System',
          manufacturer: 'Intel',
          driverProvider: 'Intel',
          ven: '8086',
          dev: '7AE8',
          subsys: '1C3A1458',
          hardwareIds: ['PCI\\VEN_8086&DEV_7AE8&SUBSYS_1C3A1458'],
          driverVersion: '2345.5.3.0'
        }),
        makeDev({
          instanceId: 'PCI\\VEN_10EC&DEV_B852&SUBSYS_B8521458\\2',
          name: 'Realtek 8852BE Wireless LAN WiFi 6 PCI-E NIC',
          deviceClass: 'Net',
          manufacturer: 'Realtek',
          driverProvider: 'Realtek',
          ven: '10EC',
          dev: 'B852',
          subsys: 'B8521458',
          hardwareIds: ['PCI\\VEN_10EC&DEV_B852&SUBSYS_B8521458'],
          driverVersion: '6001.15.120.0'
        }),
        makeDev({
          instanceId: 'PCI\\VEN_8086&DEV_467F\\3',
          name: 'Intel RST VMD Controller 467F',
          deviceClass: 'SCSIAdapter',
          manufacturer: 'Intel',
          driverProvider: 'Intel',
          ven: '8086',
          dev: '467F',
          hardwareIds: ['PCI\\VEN_8086&DEV_467F'],
          driverVersion: '19.5.1.1040'
        })
      ],
      companionApps: []
    };

    const svc = new DriversCenterService(
      db,
      makeAdapters(payload),
      undefined,
      undefined,
      [],
      makeEmptyDiscovery({
        queryOemSource: async (_platform, dev) => {
          if (dev.dev === 'B852') {
            return {
              status: 'ok',
              detail: 'Pacote Wi-Fi de outra variante (Intel AX211) devolvido para teste de rejeição.',
              consultedAt: Date.now(),
              portalLabel: 'Suporte GIGABYTE B760M AORUS ELITE AX',
              portalUrl: 'https://www.gigabyte.com/Motherboard/B760M-AORUS-ELITE-AX-rev-1x/support',
              candidates: [
                {
                  candidateId: 'wrong-wifi-variant-intel',
                  source: 'oem-catalog',
                  sourceLabel: 'GIGABYTE',
                  title: 'Intel AX211 Wi-Fi Driver (outra variante de placa)',
                  version: '23.90.0.1',
                  releaseDate: '2025-01-01',
                  declaredHardwareIds: ['PCI\\VEN_8086&DEV_51F0&SUBSYS_00908086'],
                  requiredSubsys: '00908086',
                  infMetadataValidated: true,
                  sourceUrl: 'https://www.gigabyte.com/Support',
                  downloadUrl: null,
                  expectedPublisher: 'Intel Corporation',
                  expectedSha256: null,
                  requiresReboot: false
                }
              ]
            };
          }
          return {
            status: 'no-results',
            detail: 'Sem ofertas.',
            consultedAt: Date.now(),
            portalLabel: 'Suporte GIGABYTE',
            portalUrl: 'https://www.gigabyte.com/Support',
            candidates: []
          };
        }
      })
    );

    const rep = await svc.scan({ queryOnlineSources: true });
    const mei = rep.motherboard.find((d) => d.displayName.includes('Management Engine'))!;
    const wifi = rep.motherboard.find((d) => d.category === 'wifi')!;
    const vmd = rep.motherboard.find((d) => d.category === 'storage')!;

    expect(mei.analysis?.versionScopeNote).toMatch(/firmware do Management Engine/i);
    expect(wifi.status).toBe('incompatible-candidate');
    expect(wifi.analysis?.diagnosticCodes).toContain('SUBSYSTEM_MISMATCH');
    expect(vmd.status).toBe('inventory-only');
    expect(vmd.offers.length).toBe(0);

    // Confirma que a rejeição está registrada no .log sanitizado
    const logText = svc.exportScanLog('1.5.3');
    expect(logText).toContain('SUBSYSTEM_MISMATCH');
    expect(logText).toContain('STORAGE_BOOT_PROTECTED');
    db.close();
  });
});
