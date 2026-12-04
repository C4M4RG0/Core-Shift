import { describe, expect, it } from 'vitest';
import {
  buildOfficialSupportUrl,
  compareDriverLists,
  findUpdateFailureProximities,
  UpdatesDriversService,
  type RawUpdatesDriversPayload
} from '@core/diagnostics/updates-drivers';
import { ReliabilityService } from '@core/diagnostics/reliability';

const BASE = Date.parse('2026-12-03T12:00:00.000Z');

function makePayload(): RawUpdatesDriversPayload {
  return {
    updates: [
      {
        title: '2026-11 Atualização Cumulativa para Windows 11 (KB5046617)',
        description: 'Correções de segurança e qualidade',
        kb: null,
        resultCode: 2,
        installedAt: new Date(BASE - 10 * 3600_000).toISOString(),
        supportUrl: 'http://support.microsoft.com/kb/5046617',
        source: 'Windows Update Agent'
      },
      // Mesmo KB vindo do QFE -> deve ser deduplicado mantendo o registro WUA
      {
        title: 'KB5046617 — Security Update',
        description: 'Security Update',
        kb: 'KB5046617',
        resultCode: 2,
        installedAt: new Date(BASE - 12 * 3600_000).toISOString(),
        supportUrl: null,
        source: 'Win32_QuickFixEngineering'
      },
      {
        title: 'Atualização de Driver de Vídeo (KB5049999)',
        description: null,
        kb: null,
        resultCode: 4, // Failed
        installedAt: new Date(BASE - 24 * 3600_000).toISOString(),
        supportUrl: 'https://malicious.example.com/fake',
        source: 'Windows Update Agent'
      }
    ],
    drivers: [
      {
        deviceName: 'AMD Radeon RX 7600',
        deviceClass: 'Display',
        manufacturer: 'Advanced Micro Devices, Inc.',
        driverProvider: 'Advanced Micro Devices, Inc.',
        driverVersion: '32.0.11000.5',
        driverDate: '2026-11-10T00:00:00.000Z',
        infName: 'oem12.inf',
        isSigned: true,
        pnpDeviceId: 'PCI\\VEN_1002&DEV_7480'
      },
      {
        deviceName: 'Realtek PCIe GbE Family Controller',
        deviceClass: 'Net',
        manufacturer: 'Realtek',
        driverProvider: 'Realtek',
        driverVersion: '10.68.815.2025',
        driverDate: '2025-08-15T00:00:00.000Z',
        infName: 'oem4.inf',
        isSigned: true,
        pnpDeviceId: 'PCI\\VEN_10EC&DEV_8168'
      }
    ],
    sources: [
      { name: 'Windows Update Agent (COM)', status: 'ok', itemsRead: 2, detail: null },
      { name: 'Win32_QuickFixEngineering (CIM)', status: 'ok', itemsRead: 1, detail: null },
      { name: 'Win32_PnPSignedDriver (CIM)', status: 'ok', itemsRead: 2, detail: null }
    ]
  };
}

describe('Histórico de Atualizações e Drivers', () => {
  it('funciona sem catálogo externo, deduplica KBs, valida URL oficial e cruza proximidade temporal com falhas', async () => {
    const reliability = new ReliabilityService(async () => ({
      days: 30,
      windowStart: new Date(BASE - 30 * 86400_000).toISOString(),
      windowEnd: new Date(BASE).toISOString(),
      events: [
        {
          recordId: 900,
          logName: 'System',
          source: 'Microsoft-Windows-Kernel-Power',
          eventId: 41,
          level: 1,
          // 4 horas após a instalação do KB5046617
          timeCreated: new Date(BASE - 6 * 3600_000).toISOString(),
          message: 'Reinicialização inesperada.'
        }
      ],
      sources: [{ logName: 'System', description: 'Sistema', status: 'ok', eventsRead: 1, detail: null }]
    }));

    const service = new UpdatesDriversService(async () => makePayload(), reliability);
    const report = await service.query();

    // KB5046617 deduplicado (3 brutos -> 2 finais)
    expect(report.counts.updatesTotal).toBe(2);
    expect(report.counts.updatesFailed).toBe(1);
    expect(report.counts.driversTotal).toBe(2);

    const kbMain = report.updates.find((u) => u.kb === 'KB5046617');
    expect(kbMain?.source).toBe('Windows Update Agent');
    expect(kbMain?.supportUrl).toBe('https://support.microsoft.com/kb/5046617');

    // URL maliciosa ignorada -> fallback seguro para support.microsoft.com pelo KB
    const kbFailed = report.updates.find((u) => u.kb === 'KB5049999');
    expect(kbFailed?.result).toBe('failed');
    expect(kbFailed?.supportUrl).toBe('https://support.microsoft.com/help/5049999');

    // Proximidade temporal registrada SEM afirmar causalidade
    expect(report.proximities.length).toBeGreaterThanOrEqual(1);
    const prox = report.proximities.find((p) => p.updateKb === 'KB5046617');
    expect(prox?.kind).toBe('temporal-proximity');
    expect(prox?.deltaHours).toBe(4);
    expect(prox?.note).toMatch(/não comprova causalidade/i);
  });

  it('rejeita domínios fora da allowlist em buildOfficialSupportUrl', () => {
    expect(buildOfficialSupportUrl('https://evil.example.com/kb', null)).toBeNull();
    expect(buildOfficialSupportUrl('javascript:alert(1)', 'KB5012345')).toBe(
      'https://support.microsoft.com/help/5012345'
    );
  });

  it('compara versões de drivers entre duas listas', () => {
    const diffs = compareDriverLists(
      [
        {
          id: 'gpu-1',
          deviceName: 'AMD Radeon RX 7600',
          deviceClass: 'Display',
          manufacturer: 'AMD',
          driverProvider: 'AMD',
          driverVersion: '31.0.1000.1',
          driverDate: '2025-10-01T00:00:00.000Z',
          infName: null,
          isSigned: true,
          pnpDeviceId: 'gpu-1'
        },
        {
          id: 'old-usb',
          deviceName: 'USB Audio',
          deviceClass: 'MEDIA',
          manufacturer: 'Generic',
          driverProvider: 'Microsoft',
          driverVersion: '10.0.1',
          driverDate: null,
          infName: null,
          isSigned: true,
          pnpDeviceId: 'old-usb'
        }
      ],
      [
        {
          id: 'gpu-1',
          deviceName: 'AMD Radeon RX 7600',
          deviceClass: 'Display',
          manufacturer: 'AMD',
          driverProvider: 'AMD',
          driverVersion: '32.0.11000.5',
          driverDate: '2026-11-10T00:00:00.000Z',
          infName: null,
          isSigned: true,
          pnpDeviceId: 'gpu-1'
        },
        {
          id: 'new-bt',
          deviceName: 'Bluetooth Adapter',
          deviceClass: 'Bluetooth',
          manufacturer: 'Intel',
          driverProvider: 'Intel',
          driverVersion: '23.40.0.1',
          driverDate: null,
          infName: null,
          isSigned: true,
          pnpDeviceId: 'new-bt'
        }
      ]
    );

    expect(diffs.find((d) => d.kind === 'changed')?.currentVersion).toBe('32.0.11000.5');
    expect(diffs.find((d) => d.kind === 'added')?.deviceName).toBe('Bluetooth Adapter');
    expect(diffs.find((d) => d.kind === 'removed')?.deviceName).toBe('USB Audio');
  });

  it('ignora falhas ocorridas antes da instalação da atualização na proximidade pós-instalação', () => {
    const prox = findUpdateFailureProximities(
      [
        {
          uid: 'u1',
          kb: 'KB5046617',
          title: 'Atualização',
          description: null,
          result: 'succeeded',
          installedAt: new Date(BASE).toISOString(),
          ts: BASE,
          source: 'Windows Update Agent',
          supportUrl: null
        }
      ],
      [
        {
          uid: 'f1',
          recordId: 1,
          logName: 'System',
          source: 'Microsoft-Windows-Kernel-Power',
          eventId: 41,
          timeCreated: new Date(BASE - 3600_000).toISOString(), // 1h ANTES
          ts: BASE - 3600_000,
          severity: 'critical',
          category: 'unexpected-shutdown',
          summary: 'Kernel-Power 41',
          message: null,
          subject: null,
          epistemology: { observation: '', causeStatus: 'unknown', causeNote: '' }
        }
      ],
      72
    );
    expect(prox.length).toBe(0);
  });
});
