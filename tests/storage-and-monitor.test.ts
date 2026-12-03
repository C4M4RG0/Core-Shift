import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CoreDatabase } from '@core/storage/database';
import { SettingsStore } from '@core/storage/settings';
import { computeCpuUsage } from '@core/system-monitor/monitor';
import { parseBuildFromRelease, parsePowerScheme } from '@core/hardware/collector';

describe('Armazenamento, Configurações e Monitoramento', () => {
  it('persiste configurações de forma atômica e recupera arquivo corrompido', () => {
    const dir = mkdtempSync(join(tmpdir(), 'coreshift-test-'));
    try {
      const file = join(dir, 'settings.json');
      const store = new SettingsStore(file);
      expect(store.get().theme).toBe('dark');

      const updated = store.update({ theme: 'light', monitorIntervalMs: 2000, accent: '#4f8cff' });
      expect(updated.theme).toBe('light');
      expect(updated.monitorIntervalMs).toBe(2000);

      // Releitura do disco
      const store2 = new SettingsStore(file);
      expect(store2.get().theme).toBe('light');
      expect(store2.get().accent).toBe('#4f8cff');

      // Recuperação de JSON corrompido
      writeFileSync(file, '{invalid-json', 'utf8');
      const store3 = new SettingsStore(file);
      expect(store3.get().theme).toBe('dark');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('armazena e consulta logs e operações no SQLite nativo', () => {
    const db = new CoreDatabase(':memory:');
    expect(db.isAvailable).toBe(true);

    db.insertLog('info', 'test', 'Mensagem informativa', { a: 1 });
    db.insertLog('error', 'test', 'Mensagem de erro');

    const allLogs = db.listLogs(10);
    expect(allLogs.length).toBe(2);
    expect(db.listLogs(10, 'error').length).toBe(1);

    db.recordOperation({
      id: 'sim-1',
      ts: Date.now(),
      kind: 'simulation',
      optimizationIds: ['windows.visual.transparency'],
      summary: 'Simulação de teste'
    });
    const ops = db.listOperations(10);
    expect(ops.length).toBe(1);
    expect(ops[0]?.id).toBe('sim-1');
    db.close();
  });

  it('calcula uso de CPU total e por núcleo com precisão', () => {
    const prev = [
      { idle: 100, total: 200 },
      { idle: 150, total: 200 }
    ];
    const cur = [
      { idle: 120, total: 300 }, // 80% ocupado
      { idle: 230, total: 300 }  // 20% ocupado
    ];
    const res = computeCpuUsage(prev, cur);
    expect(res.perCorePct).toEqual([80, 20]);
    expect(res.usagePct).toBe(50);
  });

  it('interpreta plano de energia do powercfg e build do Windows', () => {
    const scheme = parsePowerScheme(
      'GUID do Esquema de Energia: 381b4222-f694-41f0-9685-ff5bb260df2e  (Equilibrado)'
    );
    expect(scheme.guid).toBe('381b4222-f694-41f0-9685-ff5bb260df2e');
    expect(scheme.name).toBe('Equilibrado');
    expect(parseBuildFromRelease('10.0.26100')).toBe(26100);
  });
});
