import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const workers = vi.hoisted(() => ({ mode: 'real' as 'real' | 'throw' | 'error' | 'exit' }));
vi.mock('node:worker_threads', async (original) => {
  const real = await original<typeof import('node:worker_threads')>();
  const { EventEmitter } = await import('node:events');
  class SwitchableWorker {
    constructor(...args: ConstructorParameters<typeof real.Worker>) {
      if (workers.mode === 'real') return new real.Worker(...args) as unknown as SwitchableWorker;
      if (workers.mode === 'throw') throw new Error('sem workers');
      const fake = new EventEmitter() as InstanceType<typeof EventEmitter> & { postMessage(): void; terminate(): Promise<number> };
      fake.postMessage = () => {};
      fake.terminate = async () => 0;
      const event = workers.mode;
      setImmediate(() => fake.emit(event, event === 'exit' ? 1 : new Error('falhou')));
      return fake as unknown as SwitchableWorker;
    }
  }
  return { ...real, Worker: SwitchableWorker };
});

import { BenchmarkService, runCpuBenchmark } from '@core/benchmarks/benchmark-service';
import { AlertEvaluator, type AlertReadings } from '@core/diagnostics/alerts-engine';
import { BatterySleepService, type RawBatterySleepPayload } from '@core/diagnostics/battery-sleep';
import { InventoryService } from '@core/diagnostics/inventory';
import { UpdatesDriversService } from '@core/diagnostics/updates-drivers';
import type { HardwareCollector } from '@core/hardware/collector';
import { CoreDatabase } from '@core/storage/database';
import type { AlertRule } from '@shared/types/alerts';
import type { InventoryCaptureRecord } from '@shared/types/inventory';
import type { DriverInventoryEntry } from '@shared/types/updates-drivers';
import type { BenchmarkRunRecord, CpuBenchmarkMetrics } from '@shared/types/v050';

let db: CoreDatabase;
beforeEach(() => {
  db = new CoreDatabase(':memory:');
});
afterEach(() => {
  workers.mode = 'real';
  db.close();
});

describe('v3.0.4 Etapa 3 — comparação de drivers entre capturas', () => {
  const drivers = (n: number, version = '1.0'): DriverInventoryEntry[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `d${i}`, deviceName: `Dispositivo ${i}`, deviceClass: null, manufacturer: null, driverProvider: null, driverVersion: version,
      driverDate: null, infName: null, isSigned: null, pnpDeviceId: `d${i}`
    }));
  const gpu = (id: string, driverVersion: string) => ({
    name: `GPU ${id}`, vendor: 'V', driverVersion, driverDate: null, vramBytes: null, pnpDeviceId: id, status: 'OK'
  });
  const compare = (from: object, to: object) => {
    const records: Record<string, object> = { a: { label: 'Antes', data: from }, b: { label: 'Depois', data: to } };
    const fakeDb = { getInventoryCapture: (id: string) => records[id] as InventoryCaptureRecord };
    return new UpdatesDriversService(undefined, undefined, fakeDb as unknown as CoreDatabase).compareCaptureDrivers('a', 'b');
  };

  it('listas completas: mostra mudança, inclusão e remoção', () => {
    const res = compare({ drivers: drivers(3), gpus: [] }, { drivers: [...drivers(2, '2.0'), { ...drivers(5)[4]! }], gpus: [] });
    expect(res).toMatchObject({ coverage: 'full', note: null });
    expect(res.diffs.map((d) => d.kind).sort()).toEqual(['added', 'changed', 'changed', 'removed']);
  });

  it.each([['na atual', false], ['na base', true]])('lista ausente %s: compara só as placas de vídeo presentes nas duas', (_label, swap) => {
    const full = { drivers: drivers(200), gpus: [gpu('g1', '1.0'), gpu('g2', '1.0')] };
    const missing = { driversReadFailed: true, gpus: [gpu('g1', '2.0'), gpu('g3', '1.0')] };
    const res = swap ? compare(missing, full) : compare(full, missing);
    expect(res.coverage).toBe('gpu-only');
    expect(res.diffs).toEqual([expect.objectContaining({ kind: 'changed', deviceName: 'GPU g1' })]);
    expect(res.note).toMatch(/demais drivers não puderam ser comparados/);
    expect(res.note).toContain(swap ? 'Antes' : 'Depois');
  });

  it('duas capturas antigas, sem lista de drivers, continuam comparáveis pelas placas de vídeo', () => {
    const res = compare({ gpus: [gpu('g1', '1.0')] }, { gpus: [gpu('g1', '2.0')] });
    expect(res.coverage).toBe('gpu-only');
    expect(res.diffs).toHaveLength(1);
  });

  const hardware = {
    getSystemInfo: async () => ({
      os: { caption: 'Windows', build: 26100, ubr: 1, displayVersion: '24H2' }, volumes: [], displays: [], gpus: [], disks: [], warnings: []
    }),
    getCpuDetails: async () => ({ powerPlan: { guid: null, name: 'Equilibrado' } })
  } as unknown as HardwareCollector;
  const capture = async (payload: () => Promise<object>) => {
    const updates = new UpdatesDriversService(payload as never);
    const inv = new InventoryService(db, hardware, undefined, () => updates.fetchDriversOnly(250));
    return db.getInventoryCapture((await inv.captureManual('x')).id)!;
  };

  it.each<[string, () => Promise<object>]>([
    ['consulta com erro', async () => { throw new Error('TIMEOUT'); }],
    ['fonte indisponível', async () => ({ updates: [], drivers: [], sources: [{ name: 'Win32_PnPSignedDriver (CIM)', status: 'unavailable', itemsRead: 0, detail: 'x' }] })]
  ])('%s: a captura registra que os drivers não foram lidos', async (_label, payload) => {
    const rec = await capture(payload);
    expect(rec.data.drivers).toBeUndefined();
    expect(rec.data.driversReadFailed).toBe(true);
    expect(rec.data.warnings.join()).toMatch(/drivers/i);
    expect(rec.warningCount).toBe(1);
  });

  it('leitura bem-sucedida não é marcada como falha', async () => {
    const raw = { deviceName: 'D', driverVersion: '1' };
    const rec = await capture(async () => ({ updates: [], drivers: [raw], sources: [{ name: 'Win32_PnPSignedDriver (CIM)', status: 'ok', itemsRead: 1, detail: null }] }));
    expect(rec.data.drivers).toHaveLength(1);
    expect(rec.data.driversReadFailed).toBeUndefined();
  });

  it('a tela mostra o aviso e não diz "nenhuma alteração" quando a comparação foi parcial', () => {
    const src = readFileSync('src/renderer/pages/UpdatesDriversTab.tsx', 'utf8');
    expect(src).toContain('driverComparison.note');
    expect(src).toContain("driverComparison.coverage === 'full'");
  });
});

describe('v3.0.4 Etapa 3 — alertas', () => {
  const rule: AlertRule = { id: 'r', name: 'RAM', metric: 'memory_pct', enabled: true, threshold: 80, minDurationSec: 0, cooldownSec: 600, target: null, createdAt: 0 };
  const run = (values: number[], stepMs: number) => {
    const ev = new AlertEvaluator();
    const kinds: string[] = [];
    let state = '';
    values.forEach((memoryPct, i) => {
      const r = ev.evaluate([rule], { cpuPct: null, memoryPct, thermalC: null, volumesFreeGb: {}, reliabilityFailures24h: null } as AlertReadings, 1e6 + i * stepMs);
      kinds.push(...r.events.map((e) => e.kind));
      state = r.statuses[0]!.state;
    });
    return { kinds, state };
  };

  it('oscilando dentro do intervalo de espera: um disparo e uma recuperação, com o estado da tela atualizado', () => {
    expect(run([90, 10, 90, 10, 90, 10], 5000)).toEqual({ kinds: ['triggered', 'resolved'], state: 'ok' });
    expect(run([90, 10, 90], 5000)).toEqual({ kinds: ['triggered', 'resolved'], state: 'firing' });
  });

  it('fora do intervalo de espera, cada disparo avisado tem a própria recuperação', () => {
    expect(run([90, 10, 90, 10], 700_000).kinds).toEqual(['triggered', 'resolved', 'triggered', 'resolved']);
  });

  it('disparo silenciado que persiste até o fim da espera é avisado, e a recuperação também', () => {
    expect(run([90, 10, 90, 90, 90, 90, 10], 200_000).kinds).toEqual(['triggered', 'resolved', 'triggered', 'resolved']);
  });
});

describe('v3.0.4 Etapa 3 — bateria', () => {
  const battery = (hasBattery: boolean) => ({
    hasBattery, name: hasBattery ? 'B' : null, manufacturer: null, serialNumber: null, chemistry: null, designCapacityMWh: hasBattery ? 50000 : null,
    fullChargeCapacityMWh: hasBattery ? 40000 : null, cycleCount: null, chargePct: null, acOnline: null, wmiStatus: 'ok', wmiDetail: null
  });
  const payload = (hasBattery: boolean, status: string) =>
    async () => ({ days: 1, windowStart: '', windowEnd: '', battery: battery(hasBattery), events: [], sources: [{ name: 'Win32_Battery (CIM)', status, detail: null }] }) as unknown as RawBatterySleepPayload;
  const query = async (fetcher: () => Promise<RawBatterySleepPayload>, chassis = 'notebook') => {
    const hw = { getSystemInfo: async () => ({ board: { chassis, hasBattery: chassis === 'notebook' } }), getCpuDetails: async () => null };
    const rep = await new BatterySleepService(fetcher, hw as unknown as HardwareCollector, db).query(1);
    return { status: rep.battery.status, reason: rep.battery.statusReason, samples: db.listBatterySamples(10).length };
  };

  it.each<[string, () => Promise<RawBatterySleepPayload>]>([
    ['consulta com erro', async () => { throw new Error('TIMEOUT'); }],
    ['fonte Win32_Battery indisponível', payload(false, 'unavailable')]
  ])('%s em notebook: "não foi possível consultar", sem gravar amostra', async (_label, fetcher) => {
    const r = await query(fetcher);
    expect(r).toMatchObject({ status: 'unavailable', samples: 0 });
    expect(r.reason).toMatch(/Não foi possível consultar a bateria/);
  });

  it('ausente, presente e desktop continuam como antes', async () => {
    expect((await query(payload(false, 'ok'))).status).toBe('no-battery');
    expect(await query(payload(true, 'ok'))).toMatchObject({ status: 'ok', samples: 1 });
    expect((await query(async () => { throw new Error('x'); }, 'desktop')).status).toBe('desktop-no-battery');
  });

  it('a tela tem título próprio e botão para tentar de novo', async () => {
    const { BatteryStatusPanel } = await import('@renderer/components/BatteryStatusPanel');
    const render = (status: 'unavailable' | 'no-battery') =>
      renderToStaticMarkup(React.createElement(BatteryStatusPanel, { status, reason: 'Motivo.', loading: false, onRetry: () => {} }));
    expect(render('unavailable')).toMatch(/Não foi possível consultar a bateria.*Motivo\..*Tentar de novo/s);
    expect(render('no-battery')).toMatch(/Nenhuma bateria encontrada/);
    expect(render('no-battery')).not.toMatch(/Tentar de novo/);
    expect(readFileSync('src/renderer/pages/PowerPage.tsx', 'utf8')).toContain('<BatteryStatusPanel');
  });
});

describe('v3.0.4 Etapa 3 — benchmarks', () => {
  it.each(['throw', 'error', 'exit'] as const)('processos paralelos falhando (%s): sem medição, e não um valor inventado', async (mode) => {
    workers.mode = mode;
    const cpu = await runCpuBenchmark(100);
    expect(cpu.singleThreadOpsPerSec).toBeGreaterThan(0);
    expect(cpu).toMatchObject({ multiThreadOpsPerSec: null, multiThreadMs: null });
    const saved = await new BenchmarkService(db).runBenchmark('cpu', 'x', { cpuTargetMs: 100 });
    expect(db.listBenchmarkRuns(1)[0]!.cpu).toEqual(saved.cpu);
  });

  it('medição real: usa só o tempo de trabalho dos processos', async () => {
    // Repetida: os processos terminam em ordens diferentes, e nenhum que já respondeu pode virar falha
    for (let i = 0; i < 5; i++) {
      const cpu = await runCpuBenchmark(100);
      expect(cpu.multiThreadMethod).toBe(2);
      expect(cpu.multiThreadOpsPerSec).toBeGreaterThan(0);
      expect(cpu.multiThreadMs).toBeGreaterThanOrEqual(100);
    }
  });

  const cpu = (over: Partial<CpuBenchmarkMetrics>): CpuBenchmarkMetrics => ({
    singleThreadOpsPerSec: 100, singleThreadMs: 600, multiThreadOpsPerSec: 1000, multiThreadMs: 650, threadsUsed: 12, multiThreadMethod: 2, ...over
  });

  it('valores e comparação: sem medição, registro antigo e registro antigo inventado', async () => {
    const { multiThreadOps, multiThreadDelta, deltaPct } = await import('@renderer/lib/benchmark-format');
    const old = cpu({ multiThreadMethod: undefined });
    expect(multiThreadOps(cpu({}))).toBe(1000);
    expect(multiThreadOps(old)).toBe(1000);
    expect(multiThreadOps(cpu({ multiThreadOpsPerSec: null, multiThreadMs: null }))).toBeNull();
    // Até a 3.0.3, a falha dos processos deixava ~1 ms de duração
    expect(multiThreadOps(cpu({ multiThreadMethod: undefined, multiThreadMs: 1 }))).toBeNull();
    expect(multiThreadOps(null)).toBeNull();

    expect(multiThreadDelta(cpu({}), cpu({ multiThreadOpsPerSec: 1100 }))).toEqual({ text: expect.stringContaining('+10'), note: null });
    expect(multiThreadDelta(old, cpu({}))).toEqual({ text: '—', note: expect.stringMatching(/formas diferentes/) });
    expect(multiThreadDelta(cpu({ multiThreadOpsPerSec: null }), cpu({}))).toMatchObject({ text: '—' });
    expect(deltaPct(null, 5)).toBe('—');
  });

  it('a leitura de disco é identificada como leitura com cache do Windows', async () => {
    const { describeRun } = await import('@renderer/lib/benchmark-format');
    const run = {
      cpu: cpu({ multiThreadOpsPerSec: null }), memory: null,
      storage: { fileSizeMB: 32, seqWriteMBps: 500, seqReadMBps: 9000, durationMs: 1, directory: 'x' }
    } as unknown as BenchmarkRunRecord;
    expect(describeRun(run)).toMatch(/multi-thread não disponível.*Disco: escrita 500 MB\/s, leitura com cache do Windows 9\.000 MB\/s/);
    const page = readFileSync('src/renderer/pages/BenchmarksPage.tsx', 'utf8');
    expect(page).toContain('Leitura com cache do Windows');
    expect(page).toContain('describeRun(r)');
  });
});
