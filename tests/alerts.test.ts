import { describe, expect, it } from 'vitest';
import { AlertEvaluator, type AlertReadings } from '@core/diagnostics/alerts-engine';
import { CoreDatabase, LATEST_SCHEMA_VERSION } from '@core/storage/database';
import type { AlertRule } from '@shared/types/alerts';

function makeRule(overrides: Partial<AlertRule> = {}): AlertRule {
  return {
    id: 'rule-ram',
    name: 'RAM alta',
    metric: 'memory_pct',
    enabled: true,
    threshold: 85,
    minDurationSec: 30,
    cooldownSec: 120,
    target: null,
    createdAt: 1_700_000_000_000,
    ...overrides
  };
}

function makeReadings(overrides: Partial<AlertReadings> = {}): AlertReadings {
  return {
    cpuPct: 20,
    memoryPct: 50,
    thermalC: 55,
    volumesFreeGb: { 'C:': 100 },
    reliabilityFailures24h: 0,
    ...overrides
  };
}

describe('Alertas Locais Configuráveis', () => {
  it('ignora picos curtos abaixo da duração mínima configurada', () => {
    const evaluator = new AlertEvaluator();
    const rule = makeRule({ minDurationSec: 30 });
    const t0 = 1_700_000_000_000;

    // t=0s: pico em 92% -> entra em pending, sem evento
    const r1 = evaluator.evaluate([rule], makeReadings({ memoryPct: 92 }), t0);
    expect(r1.statuses[0]?.state).toBe('pending');
    expect(r1.events.length).toBe(0);

    // t=15s: ainda em 91%, mas < 30s -> continua pending
    const r2 = evaluator.evaluate([rule], makeReadings({ memoryPct: 91 }), t0 + 15_000);
    expect(r2.statuses[0]?.state).toBe('pending');
    expect(r2.events.length).toBe(0);

    // t=20s: volta ao normal (60%) -> volta para ok sem nunca ter disparado
    const r3 = evaluator.evaluate([rule], makeReadings({ memoryPct: 60 }), t0 + 20_000);
    expect(r3.statuses[0]?.state).toBe('ok');
    expect(r3.events.length).toBe(0);
  });

  it('dispara em condição persistente, respeita cooldown na repetição e registra recuperação', () => {
    const evaluator = new AlertEvaluator();
    const rule = makeRule({ minDurationSec: 30, cooldownSec: 120 });
    const t0 = 1_700_000_000_000;

    // t=0s: inicia violação
    evaluator.evaluate([rule], makeReadings({ memoryPct: 90 }), t0);

    // t=30s: atinge duração mínima -> DISPARA com evidência de medições
    const fired = evaluator.evaluate([rule], makeReadings({ memoryPct: 94 }), t0 + 30_000);
    expect(fired.statuses[0]?.state).toBe('firing');
    expect(fired.events.length).toBe(1);
    expect(fired.events[0]?.kind).toBe('triggered');
    expect(fired.events[0]?.evidenceSummary).toContain('94');
    expect(fired.events[0]?.evidenceSummary).toContain('2 medição(ões)');

    // t=90s (60s após disparo, < 120s cooldown): continua firing, mas NÃO repete notificação
    const duringCooldown = evaluator.evaluate([rule], makeReadings({ memoryPct: 95 }), t0 + 90_000);
    expect(duringCooldown.statuses[0]?.state).toBe('firing');
    expect(duringCooldown.events.length).toBe(0);

    // t=155s (125s após disparo, >= 120s cooldown): repete notificação
    const repeated = evaluator.evaluate([rule], makeReadings({ memoryPct: 93 }), t0 + 155_000);
    expect(repeated.statuses[0]?.state).toBe('firing');
    expect(repeated.events.length).toBe(1);
    expect(repeated.events[0]?.kind).toBe('triggered');

    // t=170s: volta ao normal (55%) -> emite recuperação (resolved)
    const resolved = evaluator.evaluate([rule], makeReadings({ memoryPct: 55 }), t0 + 170_000);
    expect(resolved.statuses[0]?.state).toBe('ok');
    expect(resolved.events.length).toBe(1);
    expect(resolved.events[0]?.kind).toBe('resolved');
  });

  it('trata ausência de dados / sensor indisponível separadamente sem disparar alerta', () => {
    const evaluator = new AlertEvaluator();
    const thermalRule = makeRule({
      id: 'rule-temp',
      name: 'Temperatura alta',
      metric: 'thermal_c',
      threshold: 80,
      minDurationSec: 10
    });
    const diskRule = makeRule({
      id: 'rule-disk',
      name: 'Pouco espaço em Z:',
      metric: 'disk_free_gb',
      threshold: 10,
      target: 'Z:',
      minDurationSec: 10
    });

    const t0 = 1_700_000_000_000;
    const res = evaluator.evaluate(
      [thermalRule, diskRule],
      makeReadings({ thermalC: null, volumesFreeGb: { 'C:': 80 } }),
      t0
    );

    expect(res.events.length).toBe(0);
    expect(res.statuses[0]?.state).toBe('sensor-unavailable');
    expect(res.statuses[1]?.state).toBe('sensor-unavailable');
  });

  it('executa migração SQLite v4 e persiste regras e eventos de alerta', () => {
    const db = new CoreDatabase(':memory:');
    expect(db.schemaVersion).toBe(LATEST_SCHEMA_VERSION);

    const rule = makeRule();
    db.upsertAlertRule(rule);
    expect(db.listAlertRules().length).toBe(1);

    db.insertAlertEvent({
      id: 'alert-1',
      ruleId: rule.id,
      ruleName: rule.name,
      metric: rule.metric,
      kind: 'triggered',
      ts: Date.now(),
      observedValue: 92,
      threshold: 85,
      unit: '%',
      durationSec: 30,
      evidenceSummary: 'RAM acima de 85% por 30s'
    });
    expect(db.listAlertEvents(10).length).toBe(1);

    db.clearAlertEvents();
    expect(db.listAlertEvents(10).length).toBe(0);
    expect(db.deleteAlertRule(rule.id)).toBe(true);
    db.close();
  });
});
