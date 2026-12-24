import { statfs } from 'node:fs/promises';
import os from 'node:os';
import { runBinary } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
import type { AppLogger } from '@core/storage/logger';
import type { CpuDetails, DisplayInfo, MemoryDetails, SystemInfo } from '@shared/types/system';

export interface HardwareCollectorAdapters {
  scriptRunner?: <T>(id: 'hardware-info', params?: Record<string, string | number | boolean>, timeoutMs?: number) => Promise<T>;
  statfsFn?: (path: string) => Promise<{ bavail: number | bigint; bsize: number | bigint }>;
}

interface RawHardwarePayload {
  os: SystemInfo['os'];
  cpu: SystemInfo['cpu'];
  gpus: SystemInfo['gpus'];
  board: SystemInfo['board'];
  memory: SystemInfo['memory'];
  disks: SystemInfo['disks'];
  volumes: SystemInfo['volumes'];
  powerPlan?: { guid: string | null; name: string | null };
  warnings: string[];
}

export type DisplayProvider = () => DisplayInfo[];

export class HardwareCollector {
  private cache: SystemInfo | null = null;
  private cachedPowerPlan: { guid: string | null; name: string | null } | null = null;
  private cachedFreeSpace: { at: number; map: Record<string, number> } | null = null;
  private inflight: Promise<SystemInfo> | null = null;
  private readonly scriptRunner: NonNullable<HardwareCollectorAdapters['scriptRunner']>;
  private readonly statfsFn: NonNullable<HardwareCollectorAdapters['statfsFn']>;

  constructor(
    private readonly getDisplays: DisplayProvider,
    private readonly logger?: AppLogger,
    adapters?: HardwareCollectorAdapters
  ) {
    this.scriptRunner = adapters?.scriptRunner ?? runScriptJson;
    this.statfsFn = adapters?.statfsFn ?? ((p) => statfs(p));
  }

  invalidatePowerPlanCache(): void {
    this.cachedPowerPlan = null;
  }

  /**
   * Consulta leve e independente do espaço livre (GB) por unidade usando `fs.statfs`,
   * com validade curta (padrão 15 s) para que alertas e telas nunca fiquem presos ao cache inicial.
   */
  async getVolumesFreeSpace(maxAgeMs = 15_000): Promise<Record<string, number>> {
    const now = Date.now();
    if (this.cachedFreeSpace && maxAgeMs > 0 && now - this.cachedFreeSpace.at < maxAgeMs) {
      return { ...this.cachedFreeSpace.map };
    }

    const letters = new Set<string>();
    if (this.cache?.volumes) {
      for (const v of this.cache.volumes) {
        if (/^[A-Za-z]:$/.test(v.letter)) letters.add(v.letter.toUpperCase());
      }
    }
    const sysDrive = (process.env.SystemDrive || 'C:').trim().toUpperCase();
    if (/^[A-Z]:$/.test(sysDrive)) letters.add(sysDrive);

    const map: Record<string, number> = {};
    for (const letter of letters) {
      try {
        const info = await this.statfsFn(`${letter}\\`);
        const freeBytes = Number(info.bavail) * Number(info.bsize);
        if (Number.isFinite(freeBytes) && freeBytes >= 0) {
          map[letter] = Math.round((freeBytes / 1024 ** 3) * 10) / 10;
          if (this.cache) {
            const vol = this.cache.volumes.find((v) => v.letter.toUpperCase() === letter);
            if (vol) vol.freeBytes = freeBytes;
          }
        }
      } catch {
        // unidade indisponível
      }
    }

    this.cachedFreeSpace = { at: now, map };
    return { ...map };
  }

  async getSystemInfo(forceRefresh = false): Promise<SystemInfo> {
    if (!forceRefresh && this.cache) {
      return { ...this.cache, displays: this.safeDisplays() };
    }
    if (this.inflight) return this.inflight;

    this.inflight = this.collect().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private safeDisplays(): DisplayInfo[] {
    try {
      return this.getDisplays();
    } catch {
      return [];
    }
  }

  private async collect(): Promise<SystemInfo> {
    const start = Date.now();
    try {
      const raw = await this.scriptRunner<RawHardwarePayload>('hardware-info', {}, 25000);
      const nodeCpus = os.cpus();
      const info: SystemInfo = {
        os: {
          ...raw.os,
          caption: raw.os.caption ?? (raw.os.isWindows11 ? 'Windows 11' : `Windows (${os.release()})`),
          architecture: raw.os.architecture ?? os.arch(),
          lastBoot: raw.os.lastBoot ?? new Date(Date.now() - os.uptime() * 1000).toISOString()
        },
        cpu: {
          ...raw.cpu,
          name: raw.cpu.name ?? nodeCpus[0]?.model?.trim() ?? null,
          threads: raw.cpu.threads ?? (nodeCpus.length || null),
          baseClockMHz: raw.cpu.baseClockMHz ?? nodeCpus[0]?.speed ?? null
        },
        gpus: Array.isArray(raw.gpus) ? raw.gpus : [],
        board: raw.board,
        memory: {
          totalBytes: raw.memory?.totalBytes || os.totalmem(),
          modules: Array.isArray(raw.memory?.modules) ? raw.memory.modules : [],
          slotsTotal: raw.memory?.slotsTotal ?? null
        },
        disks: Array.isArray(raw.disks) ? raw.disks : [],
        volumes: Array.isArray(raw.volumes) ? raw.volumes : [],
        displays: this.safeDisplays(),
        collectedAt: Date.now(),
        collectionMs: Date.now() - start,
        warnings: Array.isArray(raw.warnings) ? raw.warnings : []
      };
      this.cache = info;
      if (raw.powerPlan && (raw.powerPlan.guid || raw.powerPlan.name)) {
        this.cachedPowerPlan = {
          guid: raw.powerPlan.guid ?? null,
          name: raw.powerPlan.name ?? null
        };
      }
      this.logger?.info('hardware', `Inventário coletado em ${info.collectionMs} ms`, {
        build: info.os.build,
        gpus: info.gpus.length,
        disks: info.disks.length,
        warnings: info.warnings.length
      });
      return info;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger?.warn('hardware', 'Falha na coleta CIM; usando fallback básico do Node.js', { error: msg });
      const cpus = os.cpus();
      const fallback: SystemInfo = {
        os: {
          caption: `Windows (${os.release()})`,
          editionId: null,
          displayVersion: null,
          build: parseBuildFromRelease(os.release()),
          ubr: null,
          architecture: os.arch(),
          isWindows11: (parseBuildFromRelease(os.release()) ?? 0) >= 22000,
          isLtsc: false,
          installDate: null,
          lastBoot: new Date(Date.now() - os.uptime() * 1000).toISOString(),
          computerName: os.hostname(),
          userIsAdmin: false
        },
        cpu: {
          name: cpus[0]?.model?.trim() ?? null,
          manufacturer: null,
          cores: null,
          threads: cpus.length || null,
          baseClockMHz: cpus[0]?.speed ?? null,
          maxClockMHz: null,
          l2CacheKB: null,
          l3CacheKB: null,
          socket: null,
          virtualizationEnabled: null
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
          firmwareType: null,
          chassis: 'desconhecido',
          hasBattery: false
        },
        memory: {
          totalBytes: os.totalmem(),
          modules: [],
          slotsTotal: null
        },
        disks: [],
        volumes: [],
        displays: this.safeDisplays(),
        collectedAt: Date.now(),
        collectionMs: Date.now() - start,
        warnings: [`Coleta detalhada indisponível: ${msg}`]
      };
      // Nunca guarda fallback de emergência em cache para permitir recuperação na próxima chamada
      return fallback;
    }
  }

  async getMemoryDetails(): Promise<MemoryDetails> {
    const raw = await runScriptJson<Omit<MemoryDetails, 'collectedAt'>>('memory-details', {}, 15000);
    return {
      automaticPageFile: raw.automaticPageFile ?? null,
      pageFiles: Array.isArray(raw.pageFiles) ? raw.pageFiles : [],
      topProcesses: Array.isArray(raw.topProcesses) ? raw.topProcesses : [],
      collectedAt: Date.now()
    };
  }

  async getCpuDetails(): Promise<CpuDetails> {
    let guid: string | null = this.cachedPowerPlan?.guid ?? null;
    let name: string | null = this.cachedPowerPlan?.name ?? null;

    if (!guid || !name) {
      try {
        const res = await runBinary('powercfg', ['/getactivescheme'], { timeoutMs: 5000, encoding: 'oem' });
        if (res.exitCode === 0) {
          const parsed = parsePowerScheme(res.stdout);
          guid = guid ?? parsed.guid;
          name = name ?? parsed.name;
        }
      } catch {
        // Mantém null
      }
    }
    return {
      powerPlan: { guid, name },
      collectedAt: Date.now()
    };
  }
}

export function parseBuildFromRelease(release: string): number | null {
  const parts = release.split('.');
  if (parts.length < 3) return null;
  const n = Number.parseInt(parts[2] ?? '', 10);
  return Number.isFinite(n) ? n : null;
}

export function parsePowerScheme(stdout: string): { guid: string | null; name: string | null } {
  const guidMatch = stdout.match(/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/);
  const nameMatch = stdout.match(/\(([^)]+)\)/);
  return {
    guid: guidMatch?.[1] ?? null,
    name: nameMatch?.[1]?.trim() ?? null
  };
}

export interface RawWin32Processor {
  NumberOfCores?: number | null;
  NumberOfEnabledCore?: number | null;
  NumberOfLogicalProcessors?: number | null;
}

/**
 * Soma núcleos físicos e processadores lógicos a partir de um ou mais objetos Win32_Processor,
 * usando NumberOfEnabledCore como alternativa quando NumberOfCores vier ausente.
 */
export function parseCpuTopology(
  raw: RawWin32Processor | readonly RawWin32Processor[] | null | undefined,
  fallbackThreads: number | null = null
): { cores: number | null; threads: number | null } {
  const list = raw ? (Array.isArray(raw) ? raw : [raw]) : [];
  let cSum = 0;
  let tSum = 0;
  for (const c of list) {
    if (!c) continue;
    if (typeof c.NumberOfCores === 'number' && c.NumberOfCores > 0) {
      cSum += Math.trunc(c.NumberOfCores);
    } else if (typeof c.NumberOfEnabledCore === 'number' && c.NumberOfEnabledCore > 0) {
      cSum += Math.trunc(c.NumberOfEnabledCore);
    }
    if (typeof c.NumberOfLogicalProcessors === 'number' && c.NumberOfLogicalProcessors > 0) {
      tSum += Math.trunc(c.NumberOfLogicalProcessors);
    }
  }
  return {
    cores: cSum > 0 ? cSum : null,
    threads: tSum > 0 ? tSum : fallbackThreads && fallbackThreads > 0 ? Math.trunc(fallbackThreads) : null
  };
}
