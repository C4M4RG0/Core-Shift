import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoreDatabase } from '@core/storage/database';
import {
  DriversCenterService,
  type DriversCenterAdapters
} from '@core/drivers-center/drivers-center-service';
import type {
  CatalogSearchResponse,
  DriverDiscoveryProvider,
  OemSearchResponse,
  WuaSearchResponse
} from '@core/drivers-center/source-discovery';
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
  const dir = makeTempDir('coreshift-compat-db-');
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

/** Plataforma real da captura: Dell Inspiron 15-3567, Windows 11 Build 26300 x64. */
const DELL_INSPIRON_PLATFORM: ComputerPlatformIdentity = {
  computerManufacturer: 'Dell Inc.',
  computerModel: 'Inspiron 15-3567',
  boardManufacturer: 'Dell Inc.',
  boardProduct: '06J0HF',
  boardRevision: 'A00',
  chassis: 'laptop',
  platformType: 'oem-laptop',
  windowsCaption: 'Microsoft Windows 11 Home Single Language',
  windowsVersion: '10.0.26300',
  windowsBuild: 26300,
  windowsArch: 'x64',
  userIsAdmin: false
};

const CAPTURE_DEVICES: readonly PnpDeviceRaw[] = [
  {
    instanceId: 'ROOT\\SPACEPORT\\0000',
    name: 'Controlador de Espaços de Armazenamento da Microsoft',
    deviceClass: 'SCSIAdapter',
    manufacturer: 'Microsoft',
    hardwareIds: ['ROOT\\Spaceport'],
    compatibleIds: [],
    driverVersion: '10.0.26100.9974',
    driverProvider: 'Microsoft',
    driverInfName: 'spaceport.inf',
    driverDate: '2024-06-01T00:00:00Z',
    problemCode: 0,
    busType: 'OTHER',
    vid: null,
    pid: null,
    usbInterface: null,
    ven: null,
    dev: null,
    subsys: null,
    isComposite: false,
    isBluetooth: false,
    isInboxDriver: true
  },
  {
    instanceId: 'USB\\VID_0CF3&PID_E005\\5&1234',
    name: 'Qualcomm QCA9565 Bluetooth 4.0',
    deviceClass: 'Bluetooth',
    manufacturer: 'Qualcomm',
    hardwareIds: ['USB\\VID_0CF3&PID_E005&REV_0001', 'USB\\VID_0CF3&PID_E005'],
    compatibleIds: ['USB\\Class_E0&SubClass_01&Prot_01'],
    driverVersion: '10.0.3.15',
    driverProvider: 'Qualcomm',
    driverInfName: 'oem1.inf',
    driverDate: '2021-01-01T00:00:00Z',
    problemCode: 0,
    busType: 'USB',
    vid: '0CF3',
    pid: 'E005',
    usbInterface: null,
    ven: null,
    dev: null,
    subsys: null,
    rev: '0001',
    isComposite: false,
    isBluetooth: true,
    isInboxDriver: false
  },
  {
    instanceId: 'PCI\\VEN_10EC&DEV_8136&SUBSYS_078C1028&REV_07\\4&1111',
    name: 'Realtek PCIe FE Family Controller',
    deviceClass: 'Net',
    manufacturer: 'Realtek',
    hardwareIds: [
      'PCI\\VEN_10EC&DEV_8136&SUBSYS_078C1028&REV_07',
      'PCI\\VEN_10EC&DEV_8136&SUBSYS_078C1028',
      'PCI\\VEN_10EC&DEV_8136'
    ],
    compatibleIds: ['PCI\\VEN_10EC&DEV_8136'],
    driverVersion: '10.11.923.2016',
    driverProvider: 'Realtek',
    driverInfName: 'oem21.inf',
    driverDate: '2016-09-23T00:00:00Z',
    problemCode: 0,
    busType: 'PCI',
    vid: null,
    pid: null,
    usbInterface: null,
    ven: '10EC',
    dev: '8136',
    subsys: '078C1028',
    rev: '07',
    isComposite: false,
    isBluetooth: false,
    isInboxDriver: false
  },
  {
    instanceId: 'PCI\\VEN_8086&DEV_9D2F&SUBSYS_078C1028&REV_21\\3&11583659&0&A0',
    name: 'Intel(R) USB 3.0 eXtensible Host Controller - 1.0 (Microsoft)',
    deviceClass: 'USB',
    manufacturer: 'Generic USB xHCI Host Controller',
    hardwareIds: [
      'PCI\\VEN_8086&DEV_9D2F&SUBSYS_078C1028&REV_21',
      'PCI\\VEN_8086&DEV_9D2F&SUBSYS_078C1028',
      'PCI\\VEN_8086&DEV_9D2F'
    ],
    compatibleIds: ['PCI\\CC_0C0330'],
    driverVersion: '10.0.26100.9974',
    driverProvider: 'Microsoft',
    driverInfName: 'usbxhci.inf',
    driverDate: '2024-06-01T00:00:00Z',
    problemCode: 0,
    busType: 'PCI',
    vid: null,
    pid: null,
    usbInterface: null,
    ven: '8086',
    dev: '9D2F',
    subsys: '078C1028',
    rev: '21',
    isComposite: false,
    isBluetooth: false,
    isInboxDriver: true
  }
];

function makeMockAdapters(payload: PnpScanRawPayload): DriversCenterAdapters {
  return {
    async scanPnp() {
      return payload;
    },
    async downloadOfficialFile(_url, destPath) {
      writeFileSync(destPath, 'mock', 'utf8');
    },
    async computeSha256() {
      return 'deadbeef';
    },
    async verifySignature() {
      return { valid: true, status: 'Valid', signerSubject: 'CN=Dell Inc.' };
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

function makeDiscoveryProvider(overrides: {
  wua?: () => Promise<WuaSearchResponse>;
  catalog?: (ids: readonly string[]) => Promise<CatalogSearchResponse>;
  oem?: (dev: PnpDeviceRaw) => Promise<OemSearchResponse>;
}): DriverDiscoveryProvider {
  const now = Date.now();
  return {
    queryWindowsUpdateAgent:
      overrides.wua ??
      (async () => ({
        status: 'no-results',
        detail: 'Windows Update Agent respondeu sem atualizações pendentes.',
        consultedAt: now,
        candidates: []
      })),
    queryMicrosoftCatalog:
      overrides.catalog ??
      (async (ids) => ({
        status: 'no-results',
        detail: `Sem resultados no Microsoft Update Catalog para ${ids[0]}.`,
        consultedAt: now,
        queriedHardwareId: ids[0] ?? '',
        manualSearchUrl: `https://www.catalog.update.microsoft.com/Search.aspx?q=${encodeURIComponent(ids[0] ?? '')}`,
        candidates: []
      })),
    queryOemSource: async (_platform, dev) =>
      overrides.oem
        ? overrides.oem(dev)
        : {
            status: 'no-results',
            detail: 'Portal OEM Dell (Inspiron 15-3567) sem feed automatizado para este item.',
            consultedAt: now,
            portalLabel: 'Suporte Oficial Dell (Inspiron 15-3567)',
            portalUrl: 'https://www.dell.com/support/home/',
            candidates: []
          }
  };
}

describe('Análise explicável de compatibilidade — Casos de regressão da captura Dell Inspiron 15-3567', () => {
  it('Qualcomm QCA9565 Bluetooth 4.0: aceita correspondência exata de HWID e rejeita candidato baseado apenas no nome', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: DELL_INSPIRON_PLATFORM,
      devices: [CAPTURE_DEVICES[1]!],
      companionApps: []
    };

    // Cenário A: correspondência exata de Hardware ID vinda da fonte OEM Dell
    const svcExact = new DriversCenterService(
      db,
      makeMockAdapters(payload),
      undefined,
      undefined,
      [],
      makeDiscoveryProvider({
        oem: async () => ({
          status: 'ok',
          detail: 'Pacote OEM Dell confirmado para Inspiron 15-3567.',
          consultedAt: Date.now(),
          portalLabel: 'Suporte Oficial Dell (Inspiron 15-3567)',
          portalUrl: 'https://www.dell.com/support/home/',
          candidates: [
            {
              candidateId: 'dell-qca9565-bt-10-0-3-22',
              source: 'oem-catalog',
              sourceLabel: 'Suporte Oficial Dell (Inspiron 15-3567)',
              title: 'Qualcomm QCA9565 Bluetooth Driver (Dell OEM)',
              version: '10.0.3.22',
              releaseDate: '2023-05-01',
              declaredHardwareIds: ['USB\\VID_0CF3&PID_E005'],
              supportedArch: ['x64'],
              minWindowsBuild: 19041,
              isOemSpecific: true,
              infMetadataValidated: true,
              sourceUrl: 'https://www.dell.com/support/home/',
              downloadUrl: 'https://downloadmirror.intel.com/mock.inf',
              expectedPublisher: 'Dell Inc.',
              expectedSha256: null,
              requiresReboot: false
            }
          ]
        })
      })
    );

    const repExact = await svcExact.scan({ queryOnlineSources: true });
    const qcaExact = repExact.motherboard[0]!;
    expect(qcaExact.status).toBe('update-available');
    expect(qcaExact.analysis?.matchedHardwareId).toBe('USB\\VID_0CF3&PID_E005');
    expect(qcaExact.analysis?.matchKind).toBe('exact-hw-id');
    expect(qcaExact.offers[0]?.proposedVersion).toBe('10.0.3.22');

    // Cenário B: candidato baseado apenas no nome (sem Hardware ID) -> rejeitado!
    const svcNameOnly = new DriversCenterService(
      db,
      makeMockAdapters(payload),
      undefined,
      undefined,
      [],
      makeDiscoveryProvider({
        wua: async () => ({
          status: 'ok',
          detail: '1 candidato retornado sem Hardware ID.',
          consultedAt: Date.now(),
          candidates: [
            {
              candidateId: 'wua-name-only-qca',
              source: 'windows-update-agent',
              sourceLabel: 'Windows Update Agent',
              title: 'Qualcomm QCA9565 Bluetooth 4.0 (sem HWID)',
              version: '10.0.3.99',
              releaseDate: '2024-01-01',
              declaredHardwareIds: [],
              infMetadataValidated: false,
              sourceUrl: 'ms-settings:windowsupdate',
              downloadUrl: null,
              expectedPublisher: 'Qualcomm',
              expectedSha256: null,
              requiresReboot: false
            }
          ]
        })
      })
    );

    const repNameOnly = await svcNameOnly.scan({ queryOnlineSources: true });
    const qcaRejected = repNameOnly.motherboard[0]!;
    expect(qcaRejected.status).toBe('incompatible-candidate');
    expect(qcaRejected.analysis?.matchKind).toBe('name-only-rejected');
    expect(qcaRejected.analysis?.rejectedCandidates[0]?.reason).toMatch(/apenas no nome|Hardware ID/i);
    db.close();
  });

  it('Realtek PCIe FE (SUBSYS_078C1028): aceita oferta OEM com SUBSYS exato e rejeita INF que exige outro SUBSYS', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: DELL_INSPIRON_PLATFORM,
      devices: [CAPTURE_DEVICES[2]!],
      companionApps: []
    };

    // Cenário A: oferta OEM válida preservando SUBSYS_078C1028
    const svcValid = new DriversCenterService(
      db,
      makeMockAdapters(payload),
      undefined,
      undefined,
      [],
      makeDiscoveryProvider({
        oem: async () => ({
          status: 'ok',
          detail: 'Pacote OEM Dell validado.',
          consultedAt: Date.now(),
          portalLabel: 'Suporte Oficial Dell (Inspiron 15-3567)',
          portalUrl: 'https://www.dell.com/support/home/',
          candidates: [
            {
              candidateId: 'dell-realtek-fe-oem',
              source: 'oem-catalog',
              sourceLabel: 'Suporte Oficial Dell (Inspiron 15-3567)',
              title: 'Realtek PCIe FE Family Controller (Dell OEM)',
              version: '10.68.815.2023',
              releaseDate: '2023-08-15',
              declaredHardwareIds: ['PCI\\VEN_10EC&DEV_8136&SUBSYS_078C1028'],
              requiredSubsys: '078C1028',
              supportedArch: ['x64'],
              minWindowsBuild: 19041,
              isOemSpecific: true,
              infMetadataValidated: true,
              sourceUrl: 'https://www.dell.com/support/home/',
              downloadUrl: 'https://downloadmirror.intel.com/mock-rtk.inf',
              expectedPublisher: 'Realtek Semiconductor Corp.',
              expectedSha256: null,
              requiresReboot: false
            }
          ]
        })
      })
    );

    const repValid = await svcValid.scan({ queryOnlineSources: true });
    expect(repValid.motherboard[0]?.status).toBe('update-available');
    expect(repValid.motherboard[0]?.analysis?.matchKind).toBe('exact-subsys');

    // Cenário B: candidato cujo INF exige outro SUBSYS (99991028) -> Candidato incompatível
    const svcWrongSubsys = new DriversCenterService(
      db,
      makeMockAdapters(payload),
      undefined,
      undefined,
      [],
      makeDiscoveryProvider({
        oem: async () => ({
          status: 'ok',
          detail: 'Pacote encontrado para outro subsistema.',
          consultedAt: Date.now(),
          portalLabel: 'Suporte Oficial Dell (Inspiron 15-3567)',
          portalUrl: 'https://www.dell.com/support/home/',
          candidates: [
            {
              candidateId: 'other-subsys-rtk',
              source: 'oem-catalog',
              sourceLabel: 'Catálogo OEM',
              title: 'Realtek PCIe FE (Outro Subsistema)',
              version: '10.70.100.2024',
              releaseDate: '2024-01-01',
              declaredHardwareIds: ['PCI\\VEN_10EC&DEV_8136&SUBSYS_99991028'],
              requiredSubsys: '99991028',
              supportedArch: ['x64'],
              infMetadataValidated: true,
              sourceUrl: 'https://www.dell.com/support/home/',
              downloadUrl: null,
              expectedPublisher: 'Realtek',
              expectedSha256: null,
              requiresReboot: false
            }
          ]
        })
      })
    );

    const repWrong = await svcWrongSubsys.scan({ queryOnlineSources: true });
    expect(repWrong.motherboard[0]?.status).toBe('incompatible-candidate');
    expect(repWrong.motherboard[0]?.analysis?.rejectedCandidates[0]?.reason).toMatch(/SUBSYS_99991028/);
    db.close();
  });

  it('Intel USB 3.0 xHCI (usbxhci.inf): identifica Driver nativo do Windows tanto sem atualização quanto com fontes indisponíveis', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: DELL_INSPIRON_PLATFORM,
      devices: [CAPTURE_DEVICES[3]!],
      companionApps: []
    };

    // Consulta bem-sucedida sem atualização
    const svcOk = new DriversCenterService(db, makeMockAdapters(payload), undefined, undefined, [], makeDiscoveryProvider({}));
    const repOk = await svcOk.scan({ queryOnlineSources: true });
    const usbOk = repOk.motherboard[0]!;
    expect(usbOk.status).toBe('windows-native-driver');
    expect(usbOk.analysis?.isWindowsNativeDriver).toBe(true);
    expect(usbOk.analysis?.consultedSources.some((s) => s.source === 'windows-update-agent' && s.status === 'no-results')).toBe(
      true
    );

    // Consulta indisponível (timeout no WUA + Catalog indisponível)
    const svcDown = new DriversCenterService(
      db,
      makeMockAdapters(payload),
      undefined,
      undefined,
      [],
      makeDiscoveryProvider({
        wua: async () => ({
          status: 'timeout',
          detail: 'Timeout ao consultar Windows Update Agent.',
          consultedAt: Date.now(),
          candidates: []
        }),
        catalog: async (ids) => ({
          status: 'unavailable',
          detail: 'Microsoft Update Catalog indisponível.',
          consultedAt: Date.now(),
          queriedHardwareId: ids[0] ?? '',
          manualSearchUrl: 'https://www.catalog.update.microsoft.com/',
          candidates: []
        })
      })
    );
    const repDown = await svcDown.scan({ queryOnlineSources: true });
    const usbDown = repDown.motherboard[0]!;
    expect(usbDown.status).toBe('windows-native-driver');
    expect(usbDown.analysis?.consultedSources.some((s) => s.status === 'timeout')).toBe(true);
    expect(usbDown.analysis?.consultedSources.some((s) => s.status === 'unavailable')).toBe(true);
    db.close();
  });

  it('Microsoft Storage Spaces (ROOT\\Spaceport): preserva Somente inventário mesmo se WUA/Catalog devolver candidato', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: DELL_INSPIRON_PLATFORM,
      devices: [CAPTURE_DEVICES[0]!],
      companionApps: []
    };

    const svc = new DriversCenterService(
      db,
      makeMockAdapters(payload),
      undefined,
      undefined,
      [],
      makeDiscoveryProvider({
        wua: async () => ({
          status: 'ok',
          detail: 'Candidato retornado para Spaceport.',
          consultedAt: Date.now(),
          candidates: [
            {
              candidateId: 'wua-spaceport-fake',
              source: 'windows-update-agent',
              sourceLabel: 'Windows Update Agent',
              title: 'Microsoft Storage Spaces Update',
              version: '10.0.26200.1',
              releaseDate: '2025-01-01',
              declaredHardwareIds: ['ROOT\\SPACEPORT'],
              infMetadataValidated: true,
              sourceUrl: 'ms-settings:windowsupdate',
              downloadUrl: null,
              expectedPublisher: 'Microsoft',
              expectedSha256: null,
              requiresReboot: true
            }
          ]
        })
      })
    );

    const rep = await svc.scan({ queryOnlineSources: true });
    const spaceport = rep.motherboard[0]!;
    expect(spaceport.status).toBe('inventory-only');
    expect(spaceport.offers.length).toBe(0);
    db.close();
  });

  it('trata bloqueio por política do WUA + ausência de catálogo como Compatibilidade inconclusiva com evidência ausente explícita', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: DELL_INSPIRON_PLATFORM,
      devices: [CAPTURE_DEVICES[1]!],
      companionApps: []
    };

    const svc = new DriversCenterService(
      db,
      makeMockAdapters(payload),
      undefined,
      undefined,
      [],
      makeDiscoveryProvider({
        wua: async () => ({
          status: 'policy-blocked',
          detail: 'Consulta ao Windows Update bloqueada por política (0x8024002E).',
          consultedAt: Date.now(),
          candidates: []
        }),
        catalog: async (ids) => ({
          status: 'unavailable',
          detail: 'Sem acesso ao Microsoft Update Catalog.',
          consultedAt: Date.now(),
          queriedHardwareId: ids[0] ?? '',
          manualSearchUrl: 'https://www.catalog.update.microsoft.com/',
          candidates: []
        }),
        oem: async () => ({
          status: 'unavailable',
          detail: 'Portal OEM indisponível.',
          consultedAt: Date.now(),
          portalLabel: 'Suporte Oficial Dell (Inspiron 15-3567)',
          portalUrl: 'https://www.dell.com/support/home/',
          candidates: []
        })
      })
    );

    const rep = await svc.scan({ queryOnlineSources: true });
    const qca = rep.motherboard[0]!;
    expect(qca.status).toBe('inconclusive');
    expect(qca.analysis?.missingEvidence).toMatch(/policy-blocked/i);
    expect(qca.analysis?.recommendedAction).toMatch(/Dell/i);
    db.close();
  });

  it('classifica como Sem atualização nas fontes consultadas quando WUA e Catalog respondem sem oferta mais nova', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: DELL_INSPIRON_PLATFORM,
      devices: [CAPTURE_DEVICES[1]!],
      companionApps: []
    };

    const svc = new DriversCenterService(db, makeMockAdapters(payload), undefined, undefined, [], makeDiscoveryProvider({}));
    const rep = await svc.scan({ queryOnlineSources: true });
    const qca = rep.motherboard[0]!;
    expect(qca.status).toBe('no-update-found');
    expect(qca.statusSummary).toMatch(/Sem atualização nas fontes consultadas/i);
    db.close();
  });

  it('rejeita candidato com build mínimo do Windows não atendido e ramo genérico em OEM mesmo com versão maior', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: { ...DELL_INSPIRON_PLATFORM, windowsBuild: 19045 },
      devices: [CAPTURE_DEVICES[2]!],
      companionApps: []
    };

    const svc = new DriversCenterService(
      db,
      makeMockAdapters(payload),
      undefined,
      undefined,
      [],
      makeDiscoveryProvider({
        oem: async () => ({
          status: 'ok',
          detail: 'Candidatos retornados.',
          consultedAt: Date.now(),
          portalLabel: 'Fornecedor',
          portalUrl: 'https://www.dell.com/support/home/',
          candidates: [
            {
              candidateId: 'win11-only-rtk',
              source: 'vendor-catalog',
              sourceLabel: 'Realtek Genérico',
              title: 'Realtek Win11 Only',
              version: '11.99.0.1',
              releaseDate: '2025-01-01',
              declaredHardwareIds: ['PCI\\VEN_10EC&DEV_8136'],
              supportedArch: ['x64'],
              minWindowsBuild: 22621,
              driverBranch: 'generic-realtek',
              isOemSpecific: false,
              infMetadataValidated: true,
              sourceUrl: 'https://www.realtek.com/',
              downloadUrl: null,
              expectedPublisher: 'Realtek',
              expectedSha256: null,
              requiresReboot: false
            }
          ]
        })
      })
    );

    const rep = await svc.scan({ queryOnlineSources: true });
    expect(rep.motherboard[0]?.status).toBe('incompatible-candidate');
    expect(rep.motherboard[0]?.analysis?.rejectedCandidates[0]?.reason).toMatch(/Build do Windows/i);
    db.close();
  });
});
