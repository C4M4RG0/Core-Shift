import { describe, expect, it } from 'vitest';
import {
  analyzeBatteryHealth,
  extractWakeSource,
  normalizeSleepEvents,
  pairSleepSessions,
  type RawBatteryInfo
} from '@core/diagnostics/battery-sleep';
import { CoreDatabase, LATEST_SCHEMA_VERSION } from '@core/storage/database';

function makeRawBattery(overrides: Partial<RawBatteryInfo> = {}): RawBatteryInfo {
  return {
    hasBattery: true,
    name: 'L20M4P71',
    manufacturer: 'SMP',
    serialNumber: 'SN-001',
    chemistry: 'Íons de Lítio',
    designCapacityMWh: 50000,
    fullChargeCapacityMWh: 42500,
    cycleCount: 140,
    chargePct: 80,
    acOnline: true,
    wmiStatus: 'ok',
    wmiDetail: null,
    ...overrides
  };
}

describe('Histórico de Bateria e Suspensão', () => {
  it('trata desktop sem bateria de forma explícita sem calcular desgaste', () => {
    const res = analyzeBatteryHealth(
      makeRawBattery({ hasBattery: false, designCapacityMWh: null, fullChargeCapacityMWh: null }),
      true
    );
    expect(res.status).toBe('desktop-no-battery');
    expect(res.healthPct).toBeNull();
    expect(res.wearPct).toBeNull();
  });

  it('trata zero inválido separadamente de dados ausentes e omite percentual de desgaste', () => {
    const zeroRes = analyzeBatteryHealth(makeRawBattery({ designCapacityMWh: 0 }), false);
    expect(zeroRes.status).toBe('invalid-zero');
    expect(zeroRes.designCapacityMWh).toBeNull();
    expect(zeroRes.healthPct).toBeNull();
    expect(zeroRes.wearPct).toBeNull();

    const missingRes = analyzeBatteryHealth(makeRawBattery({ fullChargeCapacityMWh: null }), false);
    expect(missingRes.status).toBe('missing-readings');
    expect(missingRes.healthPct).toBeNull();
    expect(missingRes.wearPct).toBeNull();
  });

  it('calcula saúde e desgaste somente quando ambas as leituras são válidas e detecta troca de bateria', () => {
    const normal = analyzeBatteryHealth(makeRawBattery(), false, []);
    expect(normal.status).toBe('ok');
    expect(normal.healthPct).toBe(85);
    expect(normal.wearPct).toBe(15);
    expect(normal.batteryReplacedDetected).toBe(false);

    // Troca de bateria por mudança de serial/ID
    const replaced = analyzeBatteryHealth(
      makeRawBattery({ serialNumber: 'SN-002', fullChargeCapacityMWh: 49500 }),
      false,
      [
        {
          ts: Date.now() - 86400_000,
          batteryId: normal.batteryId,
          designCapacityMWh: 50000,
          fullChargeCapacityMWh: 42500,
          cycleCount: 140,
          healthPct: 85
        }
      ]
    );
    expect(replaced.batteryReplacedDetected).toBe(true);
    expect(replaced.healthPct).toBe(99);
    expect(replaced.wearPct).toBe(1);
  });

  it('extrai fonte de ativação (pt-BR e en-US) e emparelha sessões de suspensão/retomada', () => {
    expect(extractWakeSource('Origem da Ativação: Botão para Ligar/Desligar\r\nOutro campo')).toBe(
      'Botão para Ligar/Desligar'
    );
    expect(extractWakeSource('Wake Source: Device - USB Root Hub (USB 3.0)')).toBe(
      'Device - USB Root Hub (USB 3.0)'
    );

    const events = normalizeSleepEvents([
      {
        recordId: 10,
        source: 'Microsoft-Windows-Kernel-Power',
        eventId: 42,
        timeCreated: '2026-12-03T01:00:00.000Z',
        message: 'O sistema está entrando em suspensão.'
      },
      {
        recordId: 11,
        source: 'Microsoft-Windows-Kernel-Power',
        eventId: 107,
        timeCreated: '2026-12-03T02:30:00.000Z',
        message: 'O sistema foi retomado da suspensão.'
      },
      {
        recordId: 12,
        source: 'Microsoft-Windows-Power-Troubleshooter',
        eventId: 1,
        timeCreated: '2026-12-03T02:30:02.000Z',
        message: 'O sistema foi retomado.\nOrigem da Ativação: Botão para Ligar/Desligar'
      }
    ]);

    const sessions = pairSleepSessions(events);
    expect(sessions.length).toBe(1);
    expect(sessions[0]?.durationMinutes).toBe(90);
    expect(sessions[0]?.wakeSource).toBe('Botão para Ligar/Desligar');
    expect(sessions[0]?.drainNote).toBeNull();
  });

  it('executa migração SQLite v3 e armazena tendência de bateria', () => {
    const db = new CoreDatabase(':memory:');
    expect(db.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    db.insertBatterySample({
      ts: 1_700_000_000_000,
      batteryId: 'SMP::SN-001',
      designCapacityMWh: 50000,
      fullChargeCapacityMWh: 45000,
      cycleCount: 80,
      healthPct: 90
    });
    const list = db.listBatterySamples(10);
    expect(list.length).toBe(1);
    expect(list[0]?.healthPct).toBe(90);
    db.close();
  });
});
