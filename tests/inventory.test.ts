import { describe, expect, it } from 'vitest';
import {
  buildInventoryCaptureRecord,
  compareInventoryCaptures
} from '@core/diagnostics/inventory';
import { CoreDatabase, LATEST_SCHEMA_VERSION } from '@core/storage/database';
import type { CpuDetails, SystemInfo } from '@shared/types/system';

function makeBaseSystem(): SystemInfo {
  return {
    os: {
      caption: 'Microsoft Windows 11 Pro',
      editionId: 'Professional',
      displayVersion: '24H2',
      build: 26100,
      ubr: 1000,
      architecture: '64 bits',
      isWindows11: true,
      isLtsc: false,
      installDate: null,
      lastBoot: null,
      computerName: 'TEST-PC',
      userIsAdmin: false
    },
    cpu: {
      name: 'AMD Ryzen 5',
      manufacturer: 'AuthenticAMD',
      cores: 6,
      threads: 12,
      baseClockMHz: 3700,
      maxClockMHz: 4200,
      l2CacheKB: 3072,
      l3CacheKB: 8192,
      socket: 'AM4',
      virtualizationEnabled: true
    },
    gpus: [
      {
        name: 'AMD Radeon RX 7600',
        vendor: 'AMD',
        driverVersion: '31.0.24002.1',
        driverDate: '2026-01-01T00:00:00.000Z',
        vramBytes: 8 * 1024 ** 3,
        pnpDeviceId: 'PCI\\VEN_1002&DEV_7480',
        status: 'OK'
      }
    ],
    board: {
      systemManufacturer: 'ASUS',
      systemModel: 'B550',
      boardManufacturer: 'ASUS',
      boardProduct: 'B550M',
      biosVendor: 'AMI',
      biosVersion: '3201',
      biosDate: null,
      firmwareType: 'UEFI',
      chassis: 'desktop',
      hasBattery: false
    },
    memory: { totalBytes: 16 * 1024 ** 3, modules: [], slotsTotal: 4 },
    disks: [
      {
        id: '0',
        model: 'NVMe SSD 1TB',
        mediaType: 'SSD',
        busType: 'NVMe',
        sizeBytes: 1000 * 1024 ** 3,
        healthStatus: 'Saudavel'
      }
    ],
    volumes: [
      { letter: 'C:', label: 'Sistema', fileSystem: 'NTFS', sizeBytes: 500 * 1024 ** 3, freeBytes: 200 * 1024 ** 3 },
      { letter: 'D:', label: 'Jogos', fileSystem: 'NTFS', sizeBytes: 500 * 1024 ** 3, freeBytes: 150 * 1024 ** 3 }
    ],
    displays: [
      {
        id: 1,
        label: 'Monitor 1',
        widthPx: 1920,
        heightPx: 1080,
        scaleFactor: 1,
        refreshHz: 144,
        primary: true,
        internal: false
      }
    ],
    collectedAt: Date.now(),
    collectionMs: 500,
    warnings: []
  };
}

const BALANCED_PLAN: CpuDetails = {
  powerPlan: { guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Equilibrado' },
  collectedAt: Date.now()
};

const HIGH_PERF_PLAN: CpuDetails = {
  powerPlan: { guid: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', name: 'Alto desempenho' },
  collectedAt: Date.now()
};

describe('Inventário do PC, Migrações SQLite e Detecção de Mudanças Externas', () => {
  it('executa migrações versionadas e persiste/exclui capturas separadas dos snapshots', () => {
    const db = new CoreDatabase(':memory:');
    expect(db.isAvailable).toBe(true);
    expect(db.schemaVersion).toBe(LATEST_SCHEMA_VERSION);

    const rec = buildInventoryCaptureRecord(makeBaseSystem(), BALANCED_PLAN, 'Linha de base');
    db.insertInventoryCapture(rec);

    const list = db.listInventoryCaptures(10);
    expect(list.length).toBe(1);
    expect(list[0]?.label).toBe('Linha de base');
    expect(list[0]?.partialRead).toBe(false);

    const loaded = db.getInventoryCapture(rec.id);
    expect(loaded?.data.os.build).toBe(26100);

    expect(db.deleteInventoryCapture(rec.id)).toBe(true);
    expect(db.listInventoryCaptures(10).length).toBe(0);
    db.close();
  });

  it('detecta alterações conhecidas entre duas capturas com origem, intervalo e atribuição externa', () => {
    const baseSys = makeBaseSystem();
    const cap1 = buildInventoryCaptureRecord(baseSys, BALANCED_PLAN, 'Antes');
    cap1.capturedAt = 1_700_000_000_000;

    const nextSys = makeBaseSystem();
    nextSys.os.ubr = 2050;
    nextSys.gpus[0]!.driverVersion = '32.0.11000.5';
    nextSys.displays[0]!.refreshHz = 60;
    nextSys.volumes = [
      nextSys.volumes[0]!,
      { letter: 'E:', label: 'Backup', fileSystem: 'NTFS', sizeBytes: 1000 * 1024 ** 3, freeBytes: 800 * 1024 ** 3 }
    ];

    const cap2 = buildInventoryCaptureRecord(nextSys, HIGH_PERF_PLAN, 'Depois');
    cap2.capturedAt = 1_700_003_600_000; // +1 hora

    const diff = compareInventoryCaptures(cap1, cap2, []);
    expect(diff.intervalMs).toBe(3_600_000);
    expect(diff.unverifiedSections.length).toBe(0);

    expect(diff.changes.find((c) => c.id === 'os:ubr')?.currentValue).toBe('2050');
    expect(diff.changes.find((c) => c.id === 'powerPlan:active')?.kind).toBe('changed');
    expect(diff.changes.find((c) => c.section === 'gpus' && c.field === 'Versão do driver')?.currentValue).toBe(
      '32.0.11000.5'
    );
    expect(diff.changes.find((c) => c.section === 'displays')?.kind).toBe('changed');
    expect(diff.changes.find((c) => c.id === 'volumes:add:E:')?.kind).toBe('added');
    expect(diff.changes.find((c) => c.id === 'volumes:rem:D:')?.kind).toBe('removed');
    expect(diff.changes.every((c) => c.attribution === 'external-or-untracked')).toBe(true);
  });

  it('nunca reporta remoção em massa quando ocorre falha parcial de leitura (WMI/CIM)', () => {
    const cap1 = buildInventoryCaptureRecord(makeBaseSystem(), BALANCED_PLAN, 'Completa');

    const partialSys = makeBaseSystem();
    partialSys.volumes = [];
    partialSys.gpus = [];
    partialSys.warnings = [
      'Falha ao consultar Win32_LogicalDisk: Acesso negado',
      'Falha ao consultar Win32_VideoController: Timeout'
    ];
    const cap2 = buildInventoryCaptureRecord(partialSys, BALANCED_PLAN, 'Parcial');
    expect(cap2.partialRead).toBe(true);

    const diff = compareInventoryCaptures(cap1, cap2, []);
    expect(diff.counts.removed).toBe(0);
    expect(diff.counts.unverified).toBe(2);
    expect(diff.unverifiedSections.map((u) => u.section).sort()).toEqual(['gpus', 'volumes']);
  });
});
