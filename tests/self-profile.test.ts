import { describe, expect, it } from 'vitest';
import {
  MAX_PROFILE_SAMPLES,
  MAX_TIMING_ENTRIES,
  SelfProfiler
} from '@core/diagnostics/self-profiler';
import { SystemMonitor } from '@core/system-monitor/monitor';

describe('Perfil de Desempenho do próprio CoreShift', () => {
  it('separa processo principal e auxiliares, compara janela aberta vs oculta e inclui configuração sem extrapolar', () => {
    let visible = true;
    const profiler = new SelfProfiler({
      getConfig: () => ({
        monitorIntervalMs: 1000,
        effectiveIntervalMs: visible ? 1000 : null,
        historyPoints: 120,
        backgroundAlertsEnabled: false,
        visualCollectionSuspended: !visible
      }),
      getProcessMetrics: () =>
        visible
          ? [
              { pid: 1, type: 'Browser', cpuPct: 1.5, workingSetKB: 100 * 1024 },
              { pid: 2, type: 'Tab', cpuPct: 2.5, workingSetKB: 200 * 1024 }
            ]
          : [
              { pid: 1, type: 'Browser', cpuPct: 0.2, workingSetKB: 80 * 1024 },
              { pid: 2, type: 'Tab', cpuPct: 0.1, workingSetKB: 120 * 1024 }
            ]
    });

    const t0 = 1_700_000_000_000;
    profiler.setWindowState('visible');
    const s1 = profiler.captureNow(t0);
    profiler.captureNow(t0 + 10_000);

    expect(s1.mainCpuPct).toBe(1.5);
    expect(s1.helpersCpuPct).toBe(2.5);
    expect(s1.totalRamKB).toBe(300 * 1024);

    visible = false;
    profiler.setWindowState('hidden');
    profiler.captureNow(t0 + 20_000);
    profiler.captureNow(t0 + 35_000);

    profiler.recordTiming('monitor-tick', 120, 1000, t0 + 1000);
    profiler.recordTiming('monitor-tick', 1450, 1000, t0 + 2000); // excedeu 1000ms

    const report = profiler.getReport();
    expect(report.comparison.visible.samples).toBe(2);
    expect(report.comparison.visible.durationSec).toBe(10);
    expect(report.comparison.visible.avgRamMB).toBe(300);

    expect(report.comparison.hidden.samples).toBe(2);
    expect(report.comparison.hidden.durationSec).toBe(15);
    expect(report.comparison.hidden.avgRamMB).toBe(200);
    expect(report.comparison.hidden.avgCpuPct!).toBeLessThan(report.comparison.visible.avgCpuPct!);

    expect(report.exceededCount).toBe(1);
    expect(report.comparison.note).toContain('1000 ms');
    expect(report.comparison.note).toMatch(/não devem ser extrapolados/i);
  });

  it('aplica limites de retenção para amostras e durações de coleta', () => {
    const profiler = new SelfProfiler({
      getConfig: () => ({
        monitorIntervalMs: 1000,
        effectiveIntervalMs: 1000,
        historyPoints: 120,
        backgroundAlertsEnabled: false,
        visualCollectionSuspended: false
      }),
      getProcessMetrics: () => [{ pid: 1, type: 'Browser', cpuPct: 1, workingSetKB: 10240 }]
    });

    for (let i = 0; i < MAX_PROFILE_SAMPLES + 30; i++) {
      profiler.captureNow(1_700_000_000_000 + i * 1000);
    }
    for (let i = 0; i < MAX_TIMING_ENTRIES + 20; i++) {
      profiler.recordTiming('monitor-tick', 5, 1000, 1_700_000_000_000 + i * 1000);
    }

    const report = profiler.getReport();
    expect(report.history.length).toBe(MAX_PROFILE_SAMPLES);
    expect(report.timings.length).toBeLessThanOrEqual(30);
  });

  it('suspende coletas visuais no SystemMonitor quando oculto sem alertas e reduz frequência com alertas ativos', () => {
    const mon = new SystemMonitor({ intervalMs: 1000, maxHistory: 60, enablePerfSampler: false });

    mon.setVisibilityMode(true, false);
    expect(mon.isVisualSuspended()).toBe(false);
    expect(mon.getEffectiveIntervalMs()).toBe(1000);

    // Oculto sem alertas em segundo plano -> suspende coleta visual
    mon.setVisibilityMode(false, false);
    expect(mon.isVisualSuspended()).toBe(true);
    expect(mon.getEffectiveIntervalMs()).toBeNull();

    // Oculto COM alertas em segundo plano autorizados -> reduz frequência (>= 5000ms)
    mon.setVisibilityMode(false, true);
    expect(mon.isVisualSuspended()).toBe(false);
    expect(mon.getEffectiveIntervalMs()).toBe(5000);

    mon.stop();
  });
});
