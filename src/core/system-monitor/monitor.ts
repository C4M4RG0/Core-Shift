import { EventEmitter } from 'node:events';
import os from 'node:os';
import { sanitizeThermalZoneC } from '@core/security/console-encoding';
import type { ChildProcess } from 'node:child_process';
import { spawnScript } from '@core/security/powershell';
import type { AppLogger } from '@core/storage/logger';
import type { MonitorSample } from '@shared/types/system';

interface CpuTimesSnapshot {
  idle: number;
  total: number;
}

interface PerfPayload {
  freqMHz: number | null;
  committedBytes: number | null;
  commitLimitBytes: number | null;
  cachedBytes: number | null;
  diskReadBps: number | null;
  diskWriteBps: number | null;
  diskActivePct: number | null;
  netDownBps: number | null;
  netUpBps: number | null;
  gpuUsagePct: number | null;
  gpuDedicatedBytes: number | null;
  processes: number | null;
  threads: number | null;
  thermalZoneC: number | null;
}

const EMPTY_PERF: PerfPayload = {
  freqMHz: null,
  committedBytes: null,
  commitLimitBytes: null,
  cachedBytes: null,
  diskReadBps: null,
  diskWriteBps: null,
  diskActivePct: null,
  netDownBps: null,
  netUpBps: null,
  gpuUsagePct: null,
  gpuDedicatedBytes: null,
  processes: null,
  threads: null,
  thermalZoneC: null
};

export class SystemMonitor extends EventEmitter {
  private timer: NodeJS.Timeout | null = null;
  private sampler: ChildProcess | null = null;
  private restartTimer: NodeJS.Timeout | null = null;
  private stableTimer: NodeJS.Timeout | null = null;
  private readonly intentionalStops = new WeakSet<ChildProcess>();
  private prevCpus: CpuTimesSnapshot[] = [];
  private latestPerf: PerfPayload = { ...EMPTY_PERF };
  private latestPerfAt = 0;
  private history: MonitorSample[] = [];
  private running = false;
  private intervalMs: number;
  private maxHistory: number;
  private restartCount = 0;
  private windowVisible = true;
  private backgroundAlertsEnabled = false;
  private visualSuspended = false;
  private onTiming?: (collector: string, durationMs: number, configuredIntervalMs: number) => void;
  private readonly spawnSamplerFn: typeof spawnScript;

  constructor(
    options: {
      intervalMs: number;
      maxHistory: number;
      enablePerfSampler?: boolean;
      onTiming?: (collector: string, durationMs: number, configuredIntervalMs: number) => void;
      spawnSamplerFn?: typeof spawnScript;
    },
    private readonly logger?: AppLogger
  ) {
    super();
    this.intervalMs = options.intervalMs;
    this.maxHistory = options.maxHistory;
    this.enablePerfSampler = options.enablePerfSampler ?? true;
    this.onTiming = options.onTiming;
    this.spawnSamplerFn = options.spawnSamplerFn ?? spawnScript;
  }

  private readonly enablePerfSampler: boolean;

  isVisualSuspended(): boolean {
    return this.visualSuspended;
  }

  getEffectiveIntervalMs(): number | null {
    if (this.visualSuspended) return null;
    if (!this.windowVisible && this.backgroundAlertsEnabled) {
      return Math.max(this.intervalMs, 5000);
    }
    return this.intervalMs;
  }

  /**
   * Reduz ou suspende coletas visuais quando a janela está oculta/minimizada,
   * mantendo apenas tarefas de segundo plano autorizadas (ex.: alertas em segundo plano).
   */
  setVisibilityMode(windowVisible: boolean, backgroundAlertsEnabled: boolean): void {
    const prevEffective = this.getEffectiveIntervalMs();
    const prevSuspended = this.visualSuspended;

    this.windowVisible = windowVisible;
    this.backgroundAlertsEnabled = backgroundAlertsEnabled;
    this.visualSuspended = !windowVisible && !backgroundAlertsEnabled;

    const nextEffective = this.getEffectiveIntervalMs();
    if (!this.running) return;

    if (this.visualSuspended) {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
      this.stopSampler();
      if (!prevSuspended) {
        this.logger?.info('monitor', 'Coletas visuais suspensas (janela oculta e sem alertas em segundo plano)');
      }
      return;
    }

    if (prevSuspended || prevEffective !== nextEffective) {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
      this.prevCpus = readCpuTimes();
      this.scheduleLoop();
      if (this.enablePerfSampler && process.platform === 'win32') {
        this.stopSampler();
        this.startSampler();
      }
      if (prevSuspended) {
        this.logger?.info('monitor', 'Coletas retomadas', { effectiveIntervalMs: nextEffective });
      }
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.prevCpus = readCpuTimes();
    this.restartCount = 0;
    if (this.enablePerfSampler && process.platform === 'win32') {
      this.startSampler();
    }
    this.scheduleLoop();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.stopSampler();
  }

  configure(options: { intervalMs?: number; maxHistory?: number }): void {
    let restartTimer = false;
    let restartSampler = false;

    if (options.intervalMs !== undefined && options.intervalMs !== this.intervalMs) {
      this.intervalMs = options.intervalMs;
      restartTimer = true;
      restartSampler = true;
    }
    if (options.maxHistory !== undefined && options.maxHistory !== this.maxHistory) {
      this.maxHistory = options.maxHistory;
      if (this.history.length > this.maxHistory) {
        this.history = this.history.slice(-this.maxHistory);
      }
    }

    if (this.running && restartTimer) {
      if (this.timer) clearInterval(this.timer);
      this.scheduleLoop();
    }
    if (this.running && restartSampler && this.enablePerfSampler && process.platform === 'win32') {
      this.stopSampler();
      this.startSampler();
    }
  }

  getHistory(): MonitorSample[] {
    return [...this.history];
  }

  private scheduleLoop(): void {
    const effective = this.getEffectiveIntervalMs();
    if (effective === null) return;
    this.timer = setInterval(() => {
      const start = Date.now();
      const sample = this.collectSample();
      const elapsed = Date.now() - start;
      this.onTiming?.('monitor-tick', elapsed, effective);

      this.history.push(sample);
      if (this.history.length > this.maxHistory) {
        this.history.splice(0, this.history.length - this.maxHistory);
      }
      this.emit('sample', sample);
    }, effective);
  }

  private collectSample(): MonitorSample {
    const now = Date.now();
    const curCpus = readCpuTimes();
    const { usagePct, perCorePct } = computeCpuUsage(this.prevCpus, curCpus);
    this.prevCpus = curCpus;

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);

    // Expira leituras antigas do sampler caso ele pare de responder.
    const perfFresh = now - this.latestPerfAt < Math.max(this.intervalMs * 6, 15000);
    const p = perfFresh ? this.latestPerf : EMPTY_PERF;

    return {
      t: now,
      cpu: {
        usagePct,
        perCorePct,
        freqMHz: p.freqMHz
      },
      memory: {
        totalBytes: totalMem,
        usedBytes: usedMem,
        availableBytes: freeMem,
        committedBytes: p.committedBytes,
        commitLimitBytes: p.commitLimitBytes,
        cachedBytes: p.cachedBytes
      },
      disk: {
        readBps: p.diskReadBps,
        writeBps: p.diskWriteBps,
        activePct: p.diskActivePct
      },
      net: {
        downBps: p.netDownBps,
        upBps: p.netUpBps
      },
      gpu: {
        usagePct: p.gpuUsagePct,
        dedicatedUsedBytes: p.gpuDedicatedBytes
      },
      processes: p.processes,
      threads: p.threads,
      thermalZoneC: sanitizeThermalZoneC(p.thermalZoneC),
      uptimeSec: Math.floor(os.uptime())
    };
  }

  private startSampler(): void {
    if (this.visualSuspended || !this.running) return;
    // Garante no máximo um amostrador ativo e cancela qualquer reinício pendente
    this.stopSampler();
    try {
      const effective = this.getEffectiveIntervalMs() ?? this.intervalMs;
      const samplerInterval = Math.max(effective, 1000);
      const child = this.spawnSamplerFn('perf-sampler', {
        IntervalMs: samplerInterval,
        OwnPid: process.pid
      });
      this.sampler = child;
      let buffer = '';

      // Recupera as tentativas de reinício após 60 s de operação estável
      this.stableTimer = setTimeout(() => {
        if (this.sampler === child && this.running) {
          this.restartCount = 0;
        }
      }, 60_000);

      child.stdout?.on('data', (chunk: Buffer) => {
        buffer += chunk.toString('utf8');
        let idx: number;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (!line.startsWith('{')) continue;
          try {
            const parsed = JSON.parse(line) as Partial<PerfPayload>;
            this.latestPerf = { ...EMPTY_PERF, ...parsed };
            this.latestPerfAt = Date.now();
          } catch {
            // Ignora linha parcial
          }
        }
      });

      child.on('exit', (code) => {
        const wasIntentional = this.intentionalStops.has(child);
        const wasCurrent = this.sampler === child;
        if (wasCurrent) {
          this.sampler = null;
          if (this.stableTimer) {
            clearTimeout(this.stableTimer);
            this.stableTimer = null;
          }
        }
        // Só reinicia se o processo encerrado era o atual e não foi parado de propósito
        if (wasCurrent && !wasIntentional && this.running && !this.visualSuspended && this.restartCount < 3) {
          this.restartCount += 1;
          this.logger?.warn('monitor', `Amostrador encerrou (código ${String(code)}); reiniciando`);
          if (this.restartTimer) clearTimeout(this.restartTimer);
          this.restartTimer = setTimeout(() => {
            this.restartTimer = null;
            if (this.running && !this.visualSuspended && !this.sampler) {
              this.startSampler();
            }
          }, 3000);
        }
      });

      child.on('error', (err) => {
        this.logger?.warn('monitor', 'Erro no amostrador de desempenho', { error: err.message });
      });
    } catch (err) {
      this.logger?.warn('monitor', 'Não foi possível iniciar o amostrador estendido', {
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  private stopSampler(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.stableTimer) {
      clearTimeout(this.stableTimer);
      this.stableTimer = null;
    }
    if (!this.sampler) return;
    const current = this.sampler;
    this.intentionalStops.add(current);
    this.sampler = null;
    try {
      current.kill();
    } catch {
      // ignore
    }
  }
}

export function readCpuTimes(): CpuTimesSnapshot[] {
  return os.cpus().map((c) => {
    const t = c.times;
    const total = t.user + t.nice + t.sys + t.idle + t.irq;
    return { idle: t.idle, total };
  });
}

export function computeCpuUsage(
  prev: readonly CpuTimesSnapshot[],
  cur: readonly CpuTimesSnapshot[]
): { usagePct: number; perCorePct: number[] } {
  if (prev.length === 0 || prev.length !== cur.length) {
    return { usagePct: 0, perCorePct: cur.map(() => 0) };
  }
  let totalDelta = 0;
  let idleDelta = 0;
  const perCorePct: number[] = [];

  for (let i = 0; i < cur.length; i++) {
    const p = prev[i]!;
    const c = cur[i]!;
    const dTotal = Math.max(0, c.total - p.total);
    const dIdle = Math.max(0, c.idle - p.idle);
    totalDelta += dTotal;
    idleDelta += dIdle;
    const pct = dTotal > 0 ? ((dTotal - dIdle) / dTotal) * 100 : 0;
    perCorePct.push(Math.round(Math.min(100, Math.max(0, pct)) * 10) / 10);
  }

  const usagePct =
    totalDelta > 0 ? Math.round(Math.min(100, Math.max(0, ((totalDelta - idleDelta) / totalDelta) * 100)) * 10) / 10 : 0;

  return { usagePct, perCorePct };
}
