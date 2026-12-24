import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlertsService } from '@core/diagnostics/alerts-engine';
import { HardwareCollector } from '@core/hardware/collector';
import { NetworkService } from '@core/network/network-service';
import { CoreDatabase } from '@core/storage/database';
import { SystemMonitor } from '@core/system-monitor/monitor';
import type { MonitorSample } from '@shared/types/system';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.useRealTimers();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('v3.0.0 Etapa 5 — Monitor, alertas e dados que não envelhecem', () => {
  it('SystemMonitor mantém no máximo 1 amostrador após trocas de intervalo, 4 ocultações/exibições e 0 após stop()', async () => {
    vi.useFakeTimers();

    const active = new Set<ChildProcess>();
    let maxConcurrent = 0;

    const spawnFake = () => {
      const ee = new EventEmitter() as ChildProcess;
      Object.assign(ee, {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
        stdin: null,
        pid: Math.floor(Math.random() * 10000),
        killed: false,
        kill: vi.fn(() => {
          (ee as { killed: boolean }).killed = true;
          active.delete(ee);
          // Simula encerramento assíncrono do processo filho ao receber kill()
          setTimeout(() => ee.emit('exit', 1, 'SIGTERM'), 10);
          return true;
        })
      });
      active.add(ee);
      if (active.size > maxConcurrent) maxConcurrent = active.size;
      return ee;
    };

    const monitor = new SystemMonitor(
      { intervalMs: 1000, historyPoints: 10, enablePerfSampler: true, spawnSamplerFn: spawnFake } as unknown as ConstructorParameters<typeof SystemMonitor>[0]
    );

    monitor.start();
    expect(active.size).toBe(1);

    // Troca de intervalo não pode deixar 2 processos ativos
    monitor.configure({ intervalMs: 2000 });
    await vi.advanceTimersByTimeAsync(3500);
    expect(active.size).toBe(1);

    // Ocultar e mostrar a janela 4 vezes seguidas não pode multiplicar processos nem gastar tentativas de reinício
    for (let i = 0; i < 4; i += 1) {
      monitor.setVisibilityMode(false, false);
      await vi.advanceTimersByTimeAsync(100);
      monitor.setVisibilityMode(true, false);
      await vi.advanceTimersByTimeAsync(3500);
      expect(active.size).toBe(1);
    }

    // stop() encerra e não deixa nenhum processo vivo mesmo após 5s
    monitor.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(active.size).toBe(0);
    expect(maxConcurrent).toBeLessThanOrEqual(1);
  });

  it('HardwareCollector não guarda fallback de emergência em cache, recupera na próxima chamada e atualiza espaço livre', async () => {
    let calls = 0;
    let freeGb = 100;

    const collector = new HardwareCollector(
      () => [],
      undefined,
      {
        scriptRunner: async () => {
          calls += 1;
          if (calls === 1) throw new Error('CIM_TEMP_FAILURE');
          return {
            os: {
              caption: 'Windows 11',
              editionId: 'Pro',
              displayVersion: '24H2',
              build: 26100,
              ubr: 1,
              architecture: 'x64',
              isWindows11: true,
              isLtsc: false,
              installDate: null,
              lastBoot: new Date().toISOString(),
              computerName: 'TEST-PC',
              userIsAdmin: true
            },
            cpu: {
              name: 'CPU',
              manufacturer: 'AMD',
              cores: 8,
              threads: 16,
              baseClockMHz: 3600,
              maxClockMHz: 4500,
              l2CacheKB: 4096,
              l3CacheKB: 32768,
              socket: 'AM4',
              virtualizationEnabled: true
            },
            gpus: [{ name: 'RTX Test', vendor: 'NVIDIA', driverVersion: '560.0', vramBytes: 8 * 1024 ** 3, pnpDeviceId: null }],
            board: {
              systemManufacturer: 'Test',
              systemModel: 'Test',
              boardManufacturer: 'Test',
              boardProduct: 'Test',
              biosVendor: 'Test',
              biosVersion: '1.0',
              biosDate: null,
              firmwareType: 'UEFI',
              chassis: 'desktop',
              hasBattery: false
            },
            memory: { totalBytes: 16 * 1024 ** 3, modules: [], slotsTotal: 4 },
            disks: [],
            volumes: [
              { letter: 'C:', label: 'Sistema', fileSystem: 'NTFS', sizeBytes: 500 * 1024 ** 3, freeBytes: 100 * 1024 ** 3 }
            ],
            warnings: []
          };
        },
        statfsFn: async () => ({
          bavail: BigInt(freeGb * 1024 * 256),
          bsize: 4096n
        })
      } as unknown as undefined
    );

    // 1ª chamada falha -> retorna fallback, mas NÃO grava em cache
    const first = await collector.getSystemInfo(false);
    expect(first.gpus).toHaveLength(0);

    // 2ª chamada tenta novamente e recupera os dados reais
    const second = await collector.getSystemInfo(false);
    expect(calls).toBe(2);
    expect(second.os.userIsAdmin).toBe(true);
    expect(second.gpus).toHaveLength(1);

    // Espaço livre cai de 100 GB para 1 GB -> consulta leve retorna valor atualizado
    freeGb = 1;
    const freshFree = await (
      collector as unknown as { getVolumesFreeSpace: (maxAgeMs?: number) => Promise<Record<string, number>> }
    ).getVolumesFreeSpace(0);
    expect(freshFree['C:']).toBeLessThan(2);
  });

  it('AlertsService dispara alerta de disco com valor atualizado e marca confiabilidade como sensor-unavailable em falha de consulta', async () => {
    const dir = makeTempDir('coreshift-e5-alerts-');
    const db = new CoreDatabase(join(dir, 'test.sqlite'));
    const monitor = new EventEmitter() as unknown as SystemMonitor;

    let currentFreeGb = 100;
    let reliabilityWarning = false;

    const fakeHardware = {
      getSystemInfo: async () => ({
        volumes: [{ letter: 'C:', freeBytes: 100 * 1024 ** 3 }]
      }),
      getVolumesFreeSpace: async () => ({ 'C:': currentFreeGb })
    } as unknown as HardwareCollector;

    const fakeReliability = {
      query: async () => ({
        totalEvents: 0,
        sources: reliabilityWarning
          ? [{ logName: 'Application', description: 'Logs de aplicativo', status: 'error' as const, eventsRead: 0, detail: 'Falha ao consultar Get-WinEvent' }]
          : [{ logName: 'Application', description: 'Logs de aplicativo', status: 'ok' as const, eventsRead: 0, detail: null }],
        events: []
      })
    };

    const firedEvents: Array<{ kind: string; ruleId: string }> = [];
    const svc = new AlertsService(
      db,
      { get: () => ({ backgroundAlertsEnabled: false }) } as unknown as ConstructorParameters<typeof AlertsService>[1],
      monitor,
      fakeHardware,
      fakeReliability as unknown as ConstructorParameters<typeof AlertsService>[4],
      (ev) => firedEvents.push({ kind: ev.kind, ruleId: ev.ruleId })
    );

    // Habilita regra de disco (< 10 GB, duração 0s) e confiabilidade
    const rules = db.listAlertRules();
    const diskRule = rules.find((r) => r.metric === 'disk_free_gb')!;
    const relRule = rules.find((r) => r.metric === 'reliability_failures')!;
    db.upsertAlertRule({ ...diskRule, enabled: true, threshold: 10, minDurationSec: 0, cooldownSec: 0 });
    db.upsertAlertRule({ ...relRule, enabled: true, threshold: 3, minDurationSec: 0, cooldownSec: 0 });

    svc.start();

    const makeSample = (t: number): MonitorSample => ({
      t,
      cpu: { usagePct: 10, perCorePct: [10], freqMHz: 3000 },
      memory: { totalBytes: 16e9, usedBytes: 4e9, availableBytes: 12e9, committedBytes: null, commitLimitBytes: null, cachedBytes: null },
      disk: { readBps: null, writeBps: null, activePct: null },
      net: { downBps: null, upBps: null },
      gpu: { usagePct: null, dedicatedUsedBytes: null },
      processes: null,
      threads: null,
      thermalZoneC: null,
      uptimeSec: 100
    });

    // 1ª amostra com 100 GB livres -> OK
    monitor.emit('sample', makeSample(1_000_000));
    await new Promise((r) => setTimeout(r, 20));
    expect(firedEvents.some((e) => e.ruleId === diskRule.id)).toBe(false);

    // Espaço cai para 1 GB + consulta de confiabilidade falha com warning
    currentFreeGb = 1;
    reliabilityWarning = true;
    monitor.emit('sample', makeSample(1_400_000));
    await new Promise((r) => setTimeout(r, 20));

    expect(firedEvents.some((e) => e.ruleId === diskRule.id && e.kind === 'triggered')).toBe(true);
    const relStatus = svc.getSnapshot().statuses.find((s) => s.rule.id === relRule.id);
    expect(relStatus?.state).toBe('sensor-unavailable');

    svc.stop();
    db.close();
  });

  it('NetworkService sinaliza isPartial=true e motivo claro quando a coleta detalhada falha/estoura o tempo', async () => {
    const net = new NetworkService(undefined, async () => {
      throw new Error('TIMEOUT');
    });
    const report = await net.getInfo();
    expect((report as { isPartial?: boolean }).isPartial).toBe(true);
    expect((report as { partialReason?: string | null }).partialReason).toMatch(/parcia|gateway|DNS/i);
  });
});
