import type { ProcessResourceUsage } from '@shared/types/app';
import type {
  CollectionTimingStat,
  SelfProfileReport,
  SelfProfileSample,
  WindowStateStats,
  WindowVisibilityState
} from '@shared/types/self-profile';

export const MAX_PROFILE_SAMPLES = 240;
export const MAX_TIMING_ENTRIES = 120;

export interface SelfProfileConfigProvider {
  getConfig(): {
    monitorIntervalMs: number;
    effectiveIntervalMs: number | null;
    historyPoints: number;
    backgroundAlertsEnabled: boolean;
    visualCollectionSuspended: boolean;
  };
  getProcessMetrics(): ProcessResourceUsage[];
}

export class SelfProfiler {
  private readonly samples: SelfProfileSample[] = [];
  private readonly timings: CollectionTimingStat[] = [];
  private windowState: WindowVisibilityState = 'visible';
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly provider: SelfProfileConfigProvider) {}

  start(sampleEveryMs = 5000): void {
    if (this.timer) return;
    this.captureNow();
    this.timer = setInterval(() => {
      this.captureNow();
    }, sampleEveryMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  setWindowState(state: WindowVisibilityState): void {
    this.windowState = state;
  }

  getWindowState(): WindowVisibilityState {
    return this.windowState;
  }

  captureNow(now = Date.now()): SelfProfileSample {
    const cfg = this.provider.getConfig();
    const procs = this.provider.getProcessMetrics();

    let mainCpu = 0;
    let mainRam = 0;
    let helpersCpu = 0;
    let helpersRam = 0;

    for (const p of procs) {
      if (p.type === 'Browser') {
        mainCpu += p.cpuPct;
        mainRam += p.workingSetKB;
      } else {
        helpersCpu += p.cpuPct;
        helpersRam += p.workingSetKB;
      }
    }

    const sample: SelfProfileSample = {
      ts: now,
      windowState: this.windowState,
      monitorIntervalMs: cfg.monitorIntervalMs,
      backgroundAlertsEnabled: cfg.backgroundAlertsEnabled,
      visualCollectionSuspended: cfg.visualCollectionSuspended,
      mainCpuPct: round1(mainCpu),
      mainRamKB: Math.round(mainRam),
      helpersCpuPct: round1(helpersCpu),
      helpersRamKB: Math.round(helpersRam),
      totalCpuPct: round1(mainCpu + helpersCpu),
      totalRamKB: Math.round(mainRam + helpersRam),
      processCount: procs.length
    };

    this.samples.push(sample);
    if (this.samples.length > MAX_PROFILE_SAMPLES) {
      this.samples.splice(0, this.samples.length - MAX_PROFILE_SAMPLES);
    }

    return sample;
  }

  recordTiming(collector: string, durationMs: number, configuredIntervalMs: number, now = Date.now()): void {
    const entry: CollectionTimingStat = {
      collector,
      durationMs: Math.max(0, Math.round(durationMs)),
      configuredIntervalMs,
      exceeded: durationMs > configuredIntervalMs,
      ts: now
    };
    this.timings.push(entry);
    if (this.timings.length > MAX_TIMING_ENTRIES) {
      this.timings.splice(0, this.timings.length - MAX_TIMING_ENTRIES);
    }
  }

  reset(): void {
    this.samples.length = 0;
    this.timings.length = 0;
    this.captureNow();
  }

  getReport(): SelfProfileReport {
    const cfg = this.provider.getConfig();
    const currentProcesses = this.provider.getProcessMetrics();
    const visibleSamples = this.samples.filter((s) => s.windowState === 'visible');
    const hiddenSamples = this.samples.filter((s) => s.windowState === 'hidden');

    const visible = computeWindowStats(visibleSamples);
    const hidden = computeWindowStats(hiddenSamples);
    const exceededCount = this.timings.filter((t) => t.exceeded).length;

    return {
      collectedAt: Date.now(),
      retentionLimits: {
        maxProfileSamples: MAX_PROFILE_SAMPLES,
        maxTimingEntries: MAX_TIMING_ENTRIES,
        maxLogEntries: 5000,
        maxAlertEvents: 500
      },
      currentConfig: {
        monitorIntervalMs: cfg.monitorIntervalMs,
        effectiveIntervalMs: cfg.effectiveIntervalMs,
        historyPoints: cfg.historyPoints,
        backgroundAlertsEnabled: cfg.backgroundAlertsEnabled
      },
      currentWindowState: this.windowState,
      visualCollectionSuspended: cfg.visualCollectionSuspended,
      currentProcesses,
      history: [...this.samples],
      timings: [...this.timings].reverse().slice(0, 30),
      exceededCount,
      comparison: {
        visible,
        hidden,
        note: `Medições reais desta sessão neste computador (intervalo configurado: ${cfg.monitorIntervalMs} ms; alertas em segundo plano: ${
          cfg.backgroundAlertsEnabled ? 'ativos' : 'desativados'
        }). Os valores refletem apenas este dispositivo e não devem ser extrapolados para outros computadores.`
      }
    };
  }
}

function computeWindowStats(list: readonly SelfProfileSample[]): WindowStateStats {
  if (list.length === 0) {
    return { samples: 0, durationSec: 0, avgCpuPct: null, avgRamMB: null, peakRamMB: null };
  }
  const firstTs = list[0]!.ts;
  const lastTs = list[list.length - 1]!.ts;
  const durationSec = Math.max(0, Math.round((lastTs - firstTs) / 1000));
  const avgCpu = list.reduce((acc, s) => acc + s.totalCpuPct, 0) / list.length;
  const avgRamKB = list.reduce((acc, s) => acc + s.totalRamKB, 0) / list.length;
  const peakRamKB = Math.max(...list.map((s) => s.totalRamKB));

  return {
    samples: list.length,
    durationSec,
    avgCpuPct: round1(avgCpu),
    avgRamMB: round1(avgRamKB / 1024),
    peakRamMB: round1(peakRamKB / 1024)
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
