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
  const dir = makeTempDir('coreshift-b550m-db-');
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

const B550M_K_PLATFORM: ComputerPlatformIdentity = {
  computerManufacturer: 'Gigabyte Technology Co., Ltd.',
  computerModel: 'B550M K',
  boardManufacturer: 'Gigabyte Technology Co., Ltd.',
  boardProduct: 'B550M K',
  boardRevision: 'x.x',
  chassis: 'desktop',
  platformType: 'custom-desktop',
  windowsCaption: 'Microsoft Windows 11 Pro',
  windowsVersion: '10.0.26100',
  windowsBuild: 26100,
  windowsArch: 'x64',
  userIsAdmin: false
};

const B550M_K_DEVICES: readonly PnpDeviceRaw[] = [
  {
    instanceId: 'ACPI\\AMDI0030\\0&SERIAL998877',
    name: 'AMD GPIO Controller',
    deviceClass: 'System',
    manufacturer: 'Advanced Micro Devices, Inc.',
    hardwareIds: ['ACPI\\VEN_AMDI&DEV_F030', 'ACPI\\AMDI0030'],
    compatibleIds: [],
    driverVersion: '3.0.5.0',
    driverProvider: 'Advanced Micro Devices, Inc.',
    driverInfName: 'oem35.inf',
    driverDate: '2024-03-01T00:00:00Z',
    problemCode: 0,
    busType: 'ACPI',
    vid: null,
    pid: null,
    usbInterface: null,
    ven: 'AMDI',
    dev: 'F030',
    subsys: null,
    isComposite: false,
    isBluetooth: false,
    isInboxDriver: false
  },
  {
    instanceId: 'HDAUDIO\\FUNC_01&VEN_1002&DEV_AA01&SUBSYS_00AA0100&REV_1008\\5&1234',
    name: 'AMD High Definition Audio Device',
    deviceClass: 'MEDIA',
    manufacturer: 'Advanced Micro Devices',
    hardwareIds: [
      'HDAUDIO\\FUNC_01&VEN_1002&DEV_AA01&SUBSYS_00AA0100&REV_1008',
      'HDAUDIO\\FUNC_01&VEN_1002&DEV_AA01&SUBSYS_00AA0100'
    ],
    compatibleIds: [],
    driverVersion: '10.0.1.41',
    driverProvider: 'Advanced Micro Devices',
    driverInfName: 'oem37.inf',
    driverDate: '2024-05-01T00:00:00Z',
    problemCode: 0,
    busType: 'OTHER',
    vid: null,
    pid: null,
    usbInterface: null,
    ven: '1002',
    dev: 'AA01',
    subsys: '00AA0100',
    rev: '1008',
    isComposite: false,
    isBluetooth: false,
    isInboxDriver: false
  },
  {
    instanceId: 'HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897&SUBSYS_1458A194&REV_1004\\5&5678',
    name: 'Realtek(R) Audio',
    deviceClass: 'MEDIA',
    manufacturer: 'Realtek',
    hardwareIds: ['HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897&SUBSYS_1458A194&REV_1004'],
    compatibleIds: [],
    driverVersion: '6.0.9500.1',
    driverProvider: 'Realtek',
    driverInfName: 'oem12.inf',
    driverDate: '2023-08-01T00:00:00Z',
    problemCode: 0,
    busType: 'OTHER',
    vid: null,
    pid: null,
    usbInterface: null,
    ven: '10EC',
    dev: '0897',
    subsys: '1458A194',
    rev: '1004',
    isComposite: false,
    isBluetooth: false,
    isInboxDriver: false
  },
  {
    instanceId: 'PCI\\VEN_10EC&DEV_8168&SUBSYS_E0001458&REV_16\\4&1122',
    name: 'Realtek PCIe GbE Family Controller (DESKTOP-TESTPC C:\\Users\\mateu)',
    deviceClass: 'Net',
    manufacturer: 'Realtek',
    hardwareIds: ['PCI\\VEN_10EC&DEV_8168&SUBSYS_E0001458&REV_16', 'PCI\\VEN_10EC&DEV_8168'],
    compatibleIds: [],
    driverVersion: '10.68.815.2023',
    driverProvider: 'Realtek',
    driverInfName: 'oem19.inf',
    driverDate: '2023-08-15T00:00:00Z',
    problemCode: 0,
    busType: 'PCI',
    vid: null,
    pid: null,
    usbInterface: null,
    ven: '10EC',
    dev: '8168',
    subsys: 'E0001458',
    rev: '16',
    isComposite: false,
    isBluetooth: false,
    isInboxDriver: false
  }
];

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
      return { valid: true, status: 'Valid', signerSubject: 'CN=Gigabyte' };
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

function makeNoResultsDiscovery(): DriverDiscoveryProvider {
  const now = Date.now();
  return {
    async queryWindowsUpdateAgent() {
      return { status: 'no-results', detail: 'WUA sem ofertas.', consultedAt: now, candidates: [] };
    },
    async queryMicrosoftCatalog(ids) {
      return {
        status: 'no-results',
        detail: `Catalog sem ofertas para ${ids[0]}.`,
        consultedAt: now,
        queriedHardwareId: ids[0] ?? '',
        manualSearchUrl: `https://www.catalog.update.microsoft.com/Search.aspx?q=${encodeURIComponent(ids[0] ?? '')}`,
        candidates: []
      };
    },
    async queryOemSource(platform) {
      const rev = platform.boardRevision;
      return {
        status: rev === 'x.x' || !rev ? 'inconclusive' : 'no-results',
        detail: rev === 'x.x' ? 'Revisão desconhecida (x.x).' : `Suporte Gigabyte B550M K rev. ${rev}.`,
        consultedAt: now,
        portalLabel: `Suporte Oficial GIGABYTE (B550M K rev. ${rev ?? 'x.x'})`,
        portalUrl:
          rev === '1.1'
            ? 'https://www.gigabyte.com/Motherboard/B550M-K-rev-11/support'
            : 'https://www.gigabyte.com/Motherboard/B550M-K-rev-10/support',
        candidates: []
      };
    }
  };
}

describe('Etapas 1 e 2 — Gigabyte B550M K, estados explicáveis e exportação de .log sanitizado', () => {
  it('mostra Aguardando consulta antes da busca online, trata revisão x.x e encaminha áudio HDMI da GPU', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: B550M_K_PLATFORM,
      devices: [...B550M_K_DEVICES],
      companionApps: []
    };

    const svc = new DriversCenterService(db, makeAdapters(payload), undefined, undefined, [], makeNoResultsDiscovery());

    // 1. Varredura inicial (sem busca online ainda)
    const repBefore = await svc.scan({ queryOnlineSources: false });
    expect(repBefore.platform.boardRevisionSource).toBe('unknown');
    expect(repBefore.platform.boardRevisionOptions).toEqual(['1.0', '1.1', '1.2']);

    const gpioBefore = repBefore.motherboard.find((d) => d.displayName === 'AMD GPIO Controller')!;
    const gpuAudio = repBefore.motherboard.find((d) => d.displayName === 'AMD High Definition Audio Device')!;
    const onboardAudio = repBefore.motherboard.find((d) => d.displayName === 'Realtek(R) Audio')!;

    expect(gpioBefore.status).toBe('awaiting-query');
    expect(gpioBefore.analysis?.diagnosticCodes).toContain('SOURCE_NOT_RUN');
    expect(gpioBefore.analysis?.diagnosticCodes).toContain('OEM_REVISION_UNKNOWN');
    expect(gpioBefore.analysis?.diagnosticCodes).toContain('SUITE_VS_DRIVER_VERSION_SEPARATED');
    expect(gpioBefore.analysis?.versionScopeNote).toMatch(/6\.10\.17\.152/);

    // Áudio HDMI/DP da GPU AMD (VEN_1002&DEV_AA01) encaminhado para Drivers de vídeo; áudio Realtek permanece separado!
    expect(gpuAudio.status).toBe('gpu-audio-redirect');
    expect(gpuAudio.category).toBe('gpu-audio');
    expect(gpuAudio.analysis?.diagnosticCodes).toContain('GPU_AUDIO_DELEGATED');
    expect(onboardAudio.category).toBe('audio');
    expect(onboardAudio.status).toBe('awaiting-query');

    // 2. Confirmação manual da revisão física da B550M K (rev. 1.1) + busca online
    await svc.confirmBoardRevision('1.1');
    const repAfter = await svc.scan({ queryOnlineSources: true });
    expect(repAfter.platform.boardRevision).toBe('1.1');
    expect(repAfter.platform.boardRevisionSource).toBe('user-confirmed');

    const gpioAfter = repAfter.motherboard.find((d) => d.displayName === 'AMD GPIO Controller')!;
    expect(gpioAfter.status).toBe('no-update-found');
    expect(gpioAfter.offers.some((o) => o.sourceUrl.includes('B550M-K-rev-11'))).toBe(true);
    expect(gpioAfter.offers.some((o) => o.sourceUrl.includes('chipsets/am4/b550'))).toBe(true);
    db.close();
  });

  it('exporta arquivo .log JSON Lines válido, sanitizado e com todos os 6 tipos de registro (incluindo varredura parcial)', async () => {
    const db = makeDb();
    const payload: PnpScanRawPayload = {
      platform: B550M_K_PLATFORM,
      devices: [...B550M_K_DEVICES],
      companionApps: []
    };

    const svc = new DriversCenterService(db, makeAdapters(payload), undefined, undefined, [], makeNoResultsDiscovery());

    // Varredura parcial (antes da consulta online)
    await svc.scan({ queryOnlineSources: false });
    const logText = svc.exportScanLog('1.5.2');
    const records = logText
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);

    const types = new Set(records.map((r) => r.type));
    expect(types.has('session_start')).toBe(true);
    expect(types.has('device_inventory')).toBe(true);
    expect(types.has('source_query')).toBe(true);
    expect(types.has('candidate_evaluation')).toBe(true);
    expect(types.has('device_decision')).toBe(true);
    expect(types.has('session_end')).toBe(true);

    const endRec = records.find((r) => r.type === 'session_end')!;
    expect(endRec.scanCompleteness).toBe('partial');

    // Sanitização: nome de usuário, nome de PC e serial de instância NÃO podem vazar; Hardware IDs DEVEM permanecer!
    expect(logText).not.toContain('C:\\Users\\mateu');
    expect(logText).not.toContain('DESKTOP-TESTPC');
    expect(logText).not.toContain('SERIAL998877');
    expect(logText).toContain('ACPI\\\\VEN_AMDI&DEV_F030');
    expect(logText).toContain('HDAUDIO\\\\FUNC_01&VEN_1002&DEV_AA01');
    db.close();
  });
});
