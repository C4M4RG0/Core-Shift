import { describe, expect, it } from 'vitest';
import {
  redactJsonValue,
  redactText,
  SupportBundleService
} from '@core/diagnostics/support-bundle';
import { ReliabilityService } from '@core/diagnostics/reliability';
import { InventoryService } from '@core/diagnostics/inventory';
import { CoreDatabase } from '@core/storage/database';
import type { HardwareCollector } from '@core/hardware/collector';
import type { SystemInfo } from '@shared/types/system';

describe('Pacote de Suporte — Prévia e Ocultação de Dados', () => {
  it('oculta identificadores, caminhos pessoais, rede, argumentos e segredos em texto livre', () => {
    const sample = [
      'Host: PC-SECRETO-99 | User: JoaoSilva | Email: joao@empresa.com',
      'Path: C:\\Users\\JoaoSilva\\Documents\\senhas.txt',
      'IP: 192.168.15.42 MAC: AA:BB:CC:DD:EE:FF',
      'Cmd: app.exe --password SuperSecret123 token=ghp_1234567890abcdefghijklmnop',
      'BitLocker: 111111-222222-333333-444444-555555-666666-777777-888888'
    ].join('\n');

    const res = redactText(sample, {
      computerName: 'PC-SECRETO-99',
      username: 'JoaoSilva'
    });

    expect(res.count).toBeGreaterThanOrEqual(7);
    expect(res.text).not.toContain('PC-SECRETO-99');
    expect(res.text).not.toContain('JoaoSilva');
    expect(res.text).not.toContain('joao@empresa.com');
    expect(res.text).not.toContain('192.168.15.42');
    expect(res.text).not.toContain('AA:BB:CC:DD:EE:FF');
    expect(res.text).not.toContain('SuperSecret123');
    expect(res.text).not.toContain('ghp_1234567890abcdefghijklmnop');
    expect(res.text).not.toContain('111111-222222');
  });

  it('preserva números de versão em JSON enquanto oculta dados sensíveis', () => {
    const stats = { count: 0, categories: new Set<string>() };
    const out = redactJsonValue(
      {
        version: '0.1.0',
        driverVersion: '32.0.11000.5',
        computerName: 'PC-TESTE',
        userDataPath: 'C:\\Users\\Maria\\AppData\\Roaming\\CoreShift',
        note: 'Conectado em 10.0.0.55 com Bearer eyJhbGciOiJIUzI1NiJ9.payload12345.sig1234567890'
      },
      { computerName: 'PC-TESTE', username: 'Maria' },
      stats
    ) as Record<string, string>;

    expect(out.version).toBe('0.1.0');
    expect(out.driverVersion).toBe('32.0.11000.5');
    expect(out.computerName).toBe('[DISPOSITIVO-OCULTO]');
    expect(out.userDataPath).toBe('[CAMINHO-PESSOAL]');
    expect(out.note).not.toContain('10.0.0.55');
    expect(out.note).not.toContain('eyJhbGciOiJIUzI1NiJ9');
  });

  it('aplica ocultação igualmente em report.md, bundle.json e logs.txt no pacote padrão', async () => {
    const db = new CoreDatabase(':memory:');
    db.insertLog(
      'error',
      'test',
      'Falha em C:\\Users\\CarlosTester\\app.exe --token sk-secret1234567890123456 em 192.168.1.99 no host WORKSTATION-XYZ'
    );

    const fakeSys: SystemInfo = {
      os: {
        caption: 'Microsoft Windows 11 Pro',
        editionId: 'Professional',
        displayVersion: '26H2',
        build: 26300,
        ubr: 10075,
        architecture: '64 bits',
        isWindows11: true,
        isLtsc: false,
        installDate: null,
        lastBoot: null,
        computerName: 'WORKSTATION-XYZ',
        userIsAdmin: false
      },
      cpu: {
        name: 'AMD Ryzen 5',
        manufacturer: 'AMD',
        cores: 6,
        threads: 12,
        baseClockMHz: 3700,
        maxClockMHz: 4200,
        l2CacheKB: 3072,
        l3CacheKB: 8192,
        socket: 'AM4',
        virtualizationEnabled: true
      },
      gpus: [],
      board: {
        systemManufacturer: null,
        systemModel: null,
        boardManufacturer: null,
        boardProduct: null,
        biosVendor: null,
        biosVersion: null,
        biosDate: null,
        firmwareType: 'UEFI',
        chassis: 'desktop',
        hasBattery: false
      },
      memory: { totalBytes: 16 * 1024 ** 3, modules: [], slotsTotal: 4 },
      disks: [],
      volumes: [],
      displays: [],
      collectedAt: Date.now(),
      collectionMs: 10,
      warnings: []
    };

    const fakeHardware = {
      getSystemInfo: async () => fakeSys,
      getCpuDetails: async () => ({ powerPlan: { guid: null, name: null }, collectedAt: Date.now() })
    } as unknown as HardwareCollector;

    const reliability = new ReliabilityService(async () => ({
      days: 7,
      windowStart: new Date(Date.now() - 7 * 86400_000).toISOString(),
      windowEnd: new Date().toISOString(),
      events: [],
      sources: []
    }));

    const inventory = new InventoryService(db, fakeHardware);

    const service = new SupportBundleService(
      () => ({
        name: 'CoreShift',
        version: '0.1.0',
        electron: '45.6.1',
        chrome: '156.0.0.0',
        node: '24.23.0',
        isPackaged: false,
        databaseAvailable: true,
        databaseError: null,
        userDataPath: 'C:\\Users\\CarlosTester\\AppData\\Roaming\\CoreShift',
        autostart: false,
        applyEnabled: false
      }),
      db,
      fakeHardware,
      reliability,
      inventory
    );

    const preview = await service.buildPreview({
      days: 7,
      includeAppInfo: true,
      includeSystemInfo: true,
      includeRecentErrors: true,
      includeReliabilityEvents: true,
      includeInventoryDiff: true,
      redactSensitiveData: true
    });

    expect(preview.files.length).toBe(3);
    expect(preview.redactionStats.enabled).toBe(true);
    expect(preview.redactionStats.totalRedactions).toBeGreaterThan(0);

    // Nenhum identificador ou segredo sintético pode vazar em nenhum dos 3 arquivos
    for (const f of preview.files) {
      expect(f.content, `${f.name} vazou computerName`).not.toContain('WORKSTATION-XYZ');
      expect(f.content, `${f.name} vazou caminho pessoal`).not.toContain('CarlosTester');
      expect(f.content, `${f.name} vazou token`).not.toContain('sk-secret1234567890123456');
      expect(f.content, `${f.name} vazou IP`).not.toContain('192.168.1.99');
    }

    db.close();
  });
});
