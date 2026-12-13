import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoreDatabase } from '@core/storage/database';
import {
  DriversCenterService,
  type DriversCenterAdapters
} from '@core/drivers-center/drivers-center-service';
import { buildZipBuffer } from '@core/drivers-center/inf-package';
import {
  MOTHERBOARD_COMPONENT_CATALOG,
  type MotherboardComponentPackage
} from '@core/drivers-center/motherboard-catalog';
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
  const dir = makeTempDir('coreshift-drv-db-');
  return new CoreDatabase(join(dir, 'test.sqlite'));
}

const TEST_ASSISTED_CATALOG: MotherboardComponentPackage[] = MOTHERBOARD_COMPONENT_CATALOG.map((pkg) =>
  pkg.offerId === 'intel-wifi-ax210-ax211-inf'
    ? {
        ...pkg,
        delivery: 'assisted-inf',
        downloadUrl: 'https://downloadmirror.intel.com/test/WiFi-23.80.0.zip'
      }
    : pkg
);

const CUSTOM_DESKTOP: ComputerPlatformIdentity = {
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
};

const OEM_LAPTOP: ComputerPlatformIdentity = {
  computerManufacturer: 'Dell Inc.',
  computerModel: 'XPS 15 9530',
  boardManufacturer: 'Dell Inc.',
  boardProduct: '012345',
  boardRevision: 'A00',
  chassis: 'laptop',
  platformType: 'oem-laptop',
  windowsCaption: 'Microsoft Windows 11 Home',
  windowsVersion: '10.0.22631',
  windowsBuild: 22631,
  windowsArch: 'x64',
  userIsAdmin: true
};

function makeDevice(overrides: Partial<PnpDeviceRaw>): PnpDeviceRaw {
  return {
    instanceId: 'USB\\VID_0000&PID_0000\\1',
    name: 'Generic Device',
    deviceClass: 'HIDClass',
    manufacturer: 'Generic',
    hardwareIds: [],
    compatibleIds: [],
    driverVersion: '10.0.22621.1',
    driverProvider: 'Microsoft',
    driverInfName: 'input.inf',
    driverDate: '2024-01-01T00:00:00Z',
    problemCode: 0,
    busType: 'USB',
    vid: null,
    pid: null,
    usbInterface: null,
    ven: null,
    dev: null,
    subsys: null,
    isComposite: false,
    isBluetooth: false,
    ...overrides
  };
}

function makeBaseAdapters(
  getPayload: () => PnpScanRawPayload,
  overrides: Partial<DriversCenterAdapters> = {}
): DriversCenterAdapters {
  return {
    async scanPnp() {
      return getPayload();
    },
    async downloadOfficialFile(_url, destPath) {
      writeFileSync(
        destPath,
        buildZipBuffer({
          'Netwtw08.INF': '[Version]\r\nSignature="$WINDOWS NT$"\r\nCatalogFile=netwtw08.cat\r\n',
          'netwtw08.cat': 'mock-signed-catalog'
        })
      );
    },
    async computeSha256() {
      return 'abc123';
    },
    async verifySignature() {
      return { valid: true, status: 'Valid', signerSubject: 'CN=Intel Corporation' };
    },
    async exportCurrentDriver(infName, destDir) {
      return {
        exported: /^oem\d+\.inf$/i.test(infName),
        backupPath: /^oem\d+\.inf$/i.test(infName) ? destDir : null,
        detail: /^oem\d+\.inf$/i.test(infName)
          ? `Exportado ${infName}`
          : `Driver inbox (${infName}) sem backup exportável.`
      };
    },
    async installInfDriver() {
      return { exitCode: 0, stdout: 'Driver package installed.', stderr: '', rebootRequired: false, keptByWindows: false };
    },
    async runOfficialInstaller() {
      return { exitCode: 0 };
    },
    async createRestorePoint() {
      return { ok: true, message: 'Ponto criado.' };
    },
    async openExternalUrl() {},
    ...overrides
  };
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

describe('Central de Drivers — Periféricos e Placa-mãe', () => {
  it('identifica periférico HID funcional sem pacote necessário como Funcionando com driver do Windows', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: CUSTOM_DESKTOP,
      devices: [
        makeDevice({
          instanceId: 'USB\\VID_1234&PID_5678\\1',
          name: 'Teclado USB Genérico',
          deviceClass: 'Keyboard',
          vid: '1234',
          pid: '5678',
          driverProvider: 'Microsoft',
          driverVersion: '10.0.22621.1'
        })
      ],
      companionApps: []
    };

    const svc = new DriversCenterService(db, makeBaseAdapters(() => payload), undefined, undefined, TEST_ASSISTED_CATALOG);
    const rep = await svc.scan();

    expect(rep.peripherals.length).toBe(1);
    expect(rep.peripherals[0]?.status).toBe('working-windows-hid');
    expect(rep.peripherals[0]?.offers.length).toBe(0);
    db.close();
  });

  it('marca receptor compartilhado ambíguo como Modelo não confirmado até confirmação explícita do usuário', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: CUSTOM_DESKTOP,
      devices: [
        makeDevice({
          instanceId: 'USB\\VID_046D&PID_C548\\5&1234',
          name: 'Logi Bolt Receiver',
          deviceClass: 'HIDClass',
          vid: '046D',
          pid: 'C548'
        })
      ],
      companionApps: []
    };

    const svc = new DriversCenterService(db, makeBaseAdapters(() => payload), undefined, undefined, TEST_ASSISTED_CATALOG);
    const rep1 = await svc.scan();

    expect(rep1.peripherals[0]?.status).toBe('model-unconfirmed');
    expect(rep1.peripherals[0]?.requiresModelConfirmation).toBe(true);
    expect(rep1.peripherals[0]?.offers.length).toBe(0);

    // Usuário confirma que o periférico pareado é MX Master 3S -> libera Logi Options+
    const rep2 = await svc.confirmDeviceModel('USB\\VID_046D&PID_C548\\5&1234', 'logitech-mx-master-3s');
    expect(rep2.peripherals[0]?.requiresModelConfirmation).toBe(false);
    expect(rep2.peripherals[0]?.offers.some((o) => o.title === 'Logi Options+')).toBe(true);
    db.close();
  });

  it('bloqueia oferta quando a revisão da placa-mãe não corresponde à revisão exigida', async () => {
    const db = makeDb();
    const customCatalog: MotherboardComponentPackage[] = [
      {
        offerId: 'rev2-only-wifi',
        category: 'wifi',
        title: 'Wi-Fi Driver Rev 2.0',
        ven: '8086',
        devs: ['2725'],
        requiredBoardRevision: 'Rev 2.0',
        sourceLabel: 'ASUS',
        sourceUrl: 'https://www.asus.com/support/',
        delivery: 'assisted-inf',
        downloadUrl: 'https://downloadmirror.intel.com/test.zip',
        expectedPublisher: 'Intel Corporation',
        expectedSha256: null,
        proposedVersion: '23.90.0.1',
        minWindowsBuild: 19041,
        supportedArch: ['x64'],
        requiresReboot: false
      }
    ];

    const payload: PnpScanRawPayload = {
      platform: CUSTOM_DESKTOP, // Rev 1.0
      devices: [
        makeDevice({
          instanceId: 'PCI\\VEN_8086&DEV_2725&SUBSYS_00248086\\1',
          name: 'Intel(R) Wi-Fi 6E AX210 160MHz',
          deviceClass: 'Net',
          busType: 'PCI',
          ven: '8086',
          dev: '2725',
          subsys: '00248086',
          driverVersion: '22.100.0.1'
        })
      ],
      companionApps: []
    };

    const svc = new DriversCenterService(db, makeBaseAdapters(() => payload), undefined, undefined, customCatalog);
    const rep = await svc.scan();

    expect(rep.motherboard[0]?.status).toBe('incompatible-candidate');
    expect(rep.motherboard[0]?.statusSummary).toMatch(/Revisão da placa-mãe/i);
    expect(rep.motherboard[0]?.offers[0]?.selectable).toBe(false);
    db.close();
  });

  it('bloqueia pacote genérico em notebook OEM e prioriza suporte oficial OEM', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: OEM_LAPTOP,
      devices: [
        makeDevice({
          instanceId: 'PCI\\VEN_8086&DEV_51F0&SUBSYS_00908086\\1',
          name: 'Intel(R) Wi-Fi 6E AX211 160MHz',
          deviceClass: 'Net',
          busType: 'PCI',
          ven: '8086',
          dev: '51F0',
          subsys: '00908086',
          driverVersion: '22.200.0.1'
        })
      ],
      companionApps: []
    };

    const svc = new DriversCenterService(db, makeBaseAdapters(() => payload), undefined, undefined, TEST_ASSISTED_CATALOG);
    const rep = await svc.scan();

    expect(rep.motherboard[0]?.status).toBe('incompatible-candidate');
    expect(rep.motherboard[0]?.offers[0]?.selectable).toBe(false);
    expect(rep.motherboard[0]?.offers[0]?.sourceUrl).toContain('dell.com');
    db.close();
  });

  it('cruza mesma placa-mãe com variantes diferentes de Wi-Fi (Intel AX210 vs MediaTek MT7922)', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: CUSTOM_DESKTOP,
      devices: [
        makeDevice({
          instanceId: 'PCI\\VEN_8086&DEV_2725\\1',
          name: 'Intel(R) Wi-Fi 6E AX210 160MHz',
          deviceClass: 'Net',
          busType: 'PCI',
          ven: '8086',
          dev: '2725',
          driverVersion: '22.100.0.1'
        }),
        makeDevice({
          instanceId: 'PCI\\VEN_14C3&DEV_0616\\2',
          name: 'RZ616 Wi-Fi 6E 160MHz (MT7922)',
          deviceClass: 'Net',
          busType: 'PCI',
          ven: '14C3',
          dev: '0616',
          driverVersion: '3.0.0.1'
        }),
        makeDevice({
          instanceId: 'PCI\\VEN_144D&DEV_A80A\\3',
          name: 'Standard NVM Express Controller',
          deviceClass: 'SCSIAdapter',
          busType: 'PCI',
          ven: '144D',
          dev: 'A80A'
        })
      ],
      companionApps: []
    };

    const svc = new DriversCenterService(db, makeBaseAdapters(() => payload), undefined, undefined, TEST_ASSISTED_CATALOG);
    const rep = await svc.scan();

    const intelWifi = rep.motherboard.find((d) => d.hardwareIdSummary.includes('VEN_8086'));
    const mtWifi = rep.motherboard.find((d) => d.hardwareIdSummary.includes('VEN_14C3'));
    const nvme = rep.motherboard.find((d) => d.category === 'storage');

    expect(intelWifi?.offers[0]?.offerId).toBe('intel-wifi-ax210-ax211-inf');
    expect(intelWifi?.offers[0]?.selectable).toBe(true);
    expect(mtWifi?.offers[0]?.offerId).toBe('mediatek-wifi-mt7922-manual');
    expect(mtWifi?.offers[0]?.delivery).toBe('manual-link');
    expect(nvme?.status).toBe('inventory-only');
    expect(nvme?.offers.length).toBe(0);
    db.close();
  });

  it('bloqueia execução quando assinatura digital é inválida e oferece link oficial manual', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: CUSTOM_DESKTOP,
      devices: [
        makeDevice({
          instanceId: 'PCI\\VEN_8086&DEV_2725\\1',
          name: 'Intel(R) Wi-Fi 6E AX210 160MHz',
          deviceClass: 'Net',
          busType: 'PCI',
          ven: '8086',
          dev: '2725',
          driverVersion: '22.100.0.1',
          driverInfName: 'oem12.inf'
        })
      ],
      companionApps: []
    };

    let installCalled = false;
    const svc = new DriversCenterService(
      db,
      makeBaseAdapters(() => payload, {
        async verifySignature() {
          return { valid: false, status: 'HashMismatch', signerSubject: 'CN=Unknown' };
        },
        async installInfDriver() {
          installCalled = true;
          return { exitCode: 0, stdout: '', stderr: '', rebootRequired: false, keptByWindows: false };
        }
      }),
      undefined,
      undefined,
      TEST_ASSISTED_CATALOG
    );

    const rep = await svc.scan();
    const dev = rep.motherboard[0]!;
    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: dev.offers[0]!.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();

    expect(installCalled).toBe(false);
    const item = svc.getQueueState().items[0]!;
    expect(item.status).toBe('failed');
    expect(item.fallbackManualUrl).toContain('intel.com');
    db.close();
  });

  it('registra driver sem backup exportável e driver mantido pela classificação do Windows (kept-by-windows)', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: CUSTOM_DESKTOP,
      devices: [
        makeDevice({
          instanceId: 'PCI\\VEN_8086&DEV_2725\\1',
          name: 'Intel(R) Wi-Fi 6E AX210 160MHz',
          deviceClass: 'Net',
          busType: 'PCI',
          ven: '8086',
          dev: '2725',
          driverVersion: '22.100.0.1',
          driverInfName: 'netwtw10.inf' // inbox / não exportável
        })
      ],
      companionApps: []
    };

    const svc = new DriversCenterService(
      db,
      makeBaseAdapters(() => payload, {
        async installInfDriver() {
          return {
            exitCode: 0,
            stdout: 'Driver already has a better match installed.',
            stderr: '',
            rebootRequired: false,
            keptByWindows: true
          };
        }
      }),
      undefined,
      undefined,
      TEST_ASSISTED_CATALOG
    );

    const rep = await svc.scan();
    const dev = rep.motherboard[0]!;
    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: dev.offers[0]!.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();

    const item = svc.getQueueState().items[0]!;
    expect(item.backupExported).toBe(false);
    expect(item.backupDetail).toMatch(/sem backup exportável/i);
    expect(item.status).toBe('kept-by-windows');
    db.close();
  });

  it('registra reinicialização pendente no SQLite v8 e confirma automaticamente na próxima abertura', async () => {
    const db = makeDb();
    let currentDriverVersion = '22.100.0.1';

    const getPayload = (): PnpScanRawPayload => ({
      platform: CUSTOM_DESKTOP,
      devices: [
        makeDevice({
          instanceId: 'PCI\\VEN_8086&DEV_2725\\1',
          name: 'Intel(R) Wi-Fi 6E AX210 160MHz',
          deviceClass: 'Net',
          busType: 'PCI',
          ven: '8086',
          dev: '2725',
          driverVersion: currentDriverVersion,
          driverInfName: 'oem18.inf'
        })
      ],
      companionApps: []
    });

    const svc = new DriversCenterService(
      db,
      makeBaseAdapters(getPayload, {
        async installInfDriver() {
          return {
            exitCode: 3010,
            stdout: 'Reboot required to complete installation.',
            stderr: '',
            rebootRequired: true,
            keptByWindows: false
          };
        }
      }),
      undefined,
      undefined,
      TEST_ASSISTED_CATALOG
    );

    const rep1 = await svc.scan();
    const dev = rep1.motherboard[0]!;
    await svc.startQueue({
      selections: [{ deviceId: dev.deviceId, offerId: dev.offers[0]!.offerId }],
      createRestorePoint: false,
      confirmed: true
    });
    await svc.waitForIdle();

    expect(svc.getQueueState().items[0]?.status).toBe('reboot-required');
    expect(db.listPendingDriverReboots(true).length).toBe(1);

    // Simula reinicialização do Windows com nova versão ativa
    currentDriverVersion = '23.80.0.7';
    const rep2 = await svc.scan();
    expect(rep2.pendingReboots[0]?.status).toBe('verified');
    expect(db.listPendingDriverReboots(true).length).toBe(0);
    db.close();
  });

  it('persiste Ignorar esta versão no SQLite v8 e remove oferta da seleção', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: CUSTOM_DESKTOP,
      devices: [
        makeDevice({
          instanceId: 'PCI\\VEN_8086&DEV_2725\\1',
          name: 'Intel(R) Wi-Fi 6E AX210 160MHz',
          deviceClass: 'Net',
          busType: 'PCI',
          ven: '8086',
          dev: '2725',
          driverVersion: '22.100.0.1'
        })
      ],
      companionApps: []
    };

    const svc = new DriversCenterService(db, makeBaseAdapters(() => payload), undefined, undefined, TEST_ASSISTED_CATALOG);
    const rep1 = await svc.scan();
    const dev = rep1.motherboard[0]!;
    const offerId = dev.offers[0]!.offerId;
    expect(dev.offers[0]?.selectable).toBe(true);

    const rep2 = await svc.ignoreOfferVersion(dev.deviceId, offerId);
    expect(rep2.motherboard[0]?.offers[0]?.ignored).toBe(true);
    expect(rep2.motherboard[0]?.offers[0]?.selectable).toBe(false);
    expect(rep2.ignoredCount).toBe(1);

    const rep3 = await svc.unignoreOfferVersion(dev.deviceId, offerId);
    expect(rep3.motherboard[0]?.offers[0]?.ignored).toBe(false);
    expect(rep3.motherboard[0]?.offers[0]?.selectable).toBe(true);
    db.close();
  });

  it('reconhece AULA F75 (USB/2.4G e Bluetooth) e Logitech G603 / G403 HERO', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: CUSTOM_DESKTOP,
      devices: [
        // AULA F75 via Bluetooth sem VID/PID explícito
        makeDevice({
          instanceId: 'BTHLE\\DEV_AABBCCDDEEFF\\7&1234',
          name: 'AULA-F75 5.0',
          deviceClass: 'Bluetooth',
          busType: 'BTHENUM',
          isBluetooth: true,
          vid: null,
          pid: null
        }),
        // Logitech G603 via Lightspeed receiver
        makeDevice({
          instanceId: 'USB\\VID_046D&PID_C539&MI_00\\6&9999',
          name: 'Logitech USB Input Device',
          deviceClass: 'HIDClass',
          busType: 'USB',
          vid: '046D',
          pid: 'C539',
          usbInterface: '00'
        }),
        // Logitech G403 HERO via USB
        makeDevice({
          instanceId: 'USB\\VID_046D&PID_C08F&MI_00\\6&8888',
          name: 'G403 HERO Gaming Mouse',
          deviceClass: 'Mouse',
          busType: 'USB',
          vid: '046D',
          pid: 'C08F',
          usbInterface: '00'
        })
      ],
      companionApps: []
    };

    const svc = new DriversCenterService(db, makeBaseAdapters(() => payload), undefined, undefined, TEST_ASSISTED_CATALOG);
    const rep = await svc.scan();

    const aula = rep.peripherals.find((p) => p.displayName === 'AULA F75');
    const g603 = rep.peripherals.find((p) => p.displayName === 'Logitech G603 LIGHTSPEED');
    const g403 = rep.peripherals.find((p) => p.displayName === 'Logitech G403 HERO');

    expect(aula).toBeDefined();
    expect(aula?.offers.some((o) => o.title.includes('AULA F75'))).toBe(true);

    expect(g603).toBeDefined();
    expect(g603?.offers.some((o) => o.title === 'Logitech G HUB')).toBe(true);

    expect(g403).toBeDefined();
    expect(g403?.offers.some((o) => o.title === 'Logitech G HUB')).toBe(true);
    db.close();
  });

  it('garante que pnp-devices.ps1 não sobrescreve a variável somente leitura $PID do PowerShell', () => {
    const src = readFileSync(join(process.cwd(), 'scripts', 'powershell', 'pnp-devices.ps1'), 'utf8');
    expect(src).not.toMatch(/\$pid\s*=/i);
  });
});
