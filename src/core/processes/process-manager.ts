import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { runBinary, type AllowedBinary, type ExecOptions, type ExecResult } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
import type { AppLogger } from '@core/storage/logger';
import type { ProcessEntry } from '@shared/types/management';

const PROTECTED_PROCESS_NAMES = new Set([
  'system',
  'idle',
  'registry',
  'smss',
  'csrss',
  'wininit',
  'services',
  'lsass',
  'lsaiso',
  'svchost',
  'winlogon',
  'dwm',
  'fontdrvhost',
  'memory compression',
  'msmpeng',
  'nissrv',
  'securityhealthservice',
  'securityhealthsystray',
  'explorer',
  'spoolsv',
  'audiodg',
  'wudfhost',
  'sihost',
  'taskhostw',
  'coreshift'
]);

export interface RawProcessEntry {
  pid: number;
  name: string;
  executablePath: string | null;
  company: string | null;
  description: string | null;
  cpuSeconds: number | null;
  workingSetBytes: number;
  status: string;
  startTimeIso?: string | null;
}

export interface LiveProcessIdentity {
  pid: number;
  name: string;
  executablePath: string | null;
  startTimeIso: string | null;
}

export interface TerminateExpectedIdentity {
  executablePath?: string | null;
  startTimeIso?: string | null;
}

export type ProcessInspectFn = (pid: number) => Promise<LiveProcessIdentity | null>;
export type ProcessExecRunner = (
  binary: AllowedBinary,
  args: readonly string[],
  options?: ExecOptions
) => Promise<ExecResult>;

export function evaluateProcessProtection(
  name: string,
  pid: number,
  ownPid: number = process.pid
): { protected: boolean; reason: string | null } {
  if (pid <= 4) return { protected: true, reason: 'Processo essencial do núcleo do Windows (PID <= 4).' };
  if (pid === ownPid) return { protected: true, reason: 'Processo do próprio CoreShift.' };
  if (PROTECTED_PROCESS_NAMES.has(name.toLowerCase())) {
    return { protected: true, reason: 'Processo crítico ou de segurança protegido pelo CoreShift.' };
  }
  return { protected: false, reason: null };
}

async function defaultInspectProcess(pid: number): Promise<LiveProcessIdentity | null> {
  const res = await runBinary(
    'powershell',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$p = Get-Process -Id ${Math.trunc(pid)} -ErrorAction SilentlyContinue; if (-not $p) { 'null' } else { $path = $null; $st = $null; try { $path = $p.Path } catch {}; try { $st = $p.StartTime.ToUniversalTime().ToString('o') } catch {}; [PSCustomObject]@{ pid=[int]$p.Id; name=[string]$p.ProcessName; executablePath=$path; startTimeIso=$st } | ConvertTo-Json -Compress }`
    ],
    { timeoutMs: 5000 }
  );
  if (res.exitCode !== 0) return null;
  const trimmed = res.stdout.trim();
  if (!trimmed || trimmed === 'null') return null;
  try {
    return JSON.parse(trimmed) as LiveProcessIdentity;
  } catch {
    return null;
  }
}

export class ProcessManager {
  constructor(
    private readonly logger?: AppLogger,
    private readonly fetcher: (limit: number) => Promise<{ processes: RawProcessEntry[] }> = (limit) =>
      runScriptJson<{ processes: RawProcessEntry[] }>('processes-list', { Limit: limit }, 20000),
    private readonly inspectProcessFn: ProcessInspectFn = defaultInspectProcess,
    private readonly execFn: ProcessExecRunner = runBinary
  ) {}

  async list(limit = 250): Promise<ProcessEntry[]> {
    const raw = await this.fetcher(limit);
    return (raw.processes ?? []).map((p) => {
      const prot = evaluateProcessProtection(p.name, p.pid);
      return {
        ...p,
        startTimeIso: p.startTimeIso ?? null,
        protected: prot.protected,
        protectedReason: prot.reason
      };
    });
  }

  async terminate(
    pid: number,
    processName: string,
    expected?: TerminateExpectedIdentity
  ): Promise<{ terminated: boolean; message: string }> {
    const protUi = evaluateProcessProtection(processName, pid);
    if (protUi.protected) {
      throw new Error(`PROCESS_PROTECTED: ${protUi.reason}`);
    }

    // Revalida identidade real do PID no SO imediatamente antes de encerrar (proteção contra reuso de PID)
    const live = await this.inspectProcessFn(pid);
    if (!live) {
      throw new Error(`PROCESS_NOT_FOUND: O processo ${processName} (PID ${pid}) não está mais em execução.`);
    }

    const protLive = evaluateProcessProtection(live.name, live.pid);
    if (protLive.protected) {
      throw new Error(`PROCESS_PROTECTED: ${protLive.reason}`);
    }

    if (live.name.toLowerCase() !== processName.toLowerCase()) {
      throw new Error(
        `PID_REUSED: O PID ${pid} agora pertence ao processo "${live.name}" (esperado "${processName}"). Ação cancelada por segurança.`
      );
    }

    if (expected?.executablePath && live.executablePath) {
      if (live.executablePath.toLowerCase() !== expected.executablePath.toLowerCase()) {
        throw new Error(
          `PID_REUSED: O caminho do executável do PID ${pid} divergiu do processo exibido na tela. Ação cancelada por segurança.`
        );
      }
    }

    if (expected?.startTimeIso && live.startTimeIso) {
      const expectedMs = Date.parse(expected.startTimeIso);
      const liveMs = Date.parse(live.startTimeIso);
      if (Number.isFinite(expectedMs) && Number.isFinite(liveMs) && Math.abs(liveMs - expectedMs) > 2000) {
        throw new Error(
          `PID_REUSED: O horário de início do PID ${pid} foi alterado (PID reutilizado). Ação cancelada por segurança.`
        );
      }
    }

    const res = await this.execFn('taskkill', ['/PID', String(pid), '/T'], { timeoutMs: 8000, encoding: 'oem' });
    if (res.exitCode !== 0) {
      throw new Error(
        sanitizeConsoleOutput(res.stderr) || `Não foi possível encerrar o PID ${pid} (código ${res.exitCode}).`
      );
    }
    this.logger?.info('processes', `Processo encerrado pelo usuário: ${live.name} (PID ${pid})`);
    return { terminated: true, message: `Processo ${live.name} (PID ${pid}) encerrado.` };
  }
}
