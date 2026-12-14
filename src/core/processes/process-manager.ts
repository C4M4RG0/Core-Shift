import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { runBinary } from '@core/security/exec';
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
}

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

export class ProcessManager {
  constructor(
    private readonly logger?: AppLogger,
    private readonly fetcher: (limit: number) => Promise<{ processes: RawProcessEntry[] }> = (limit) =>
      runScriptJson<{ processes: RawProcessEntry[] }>('processes-list', { Limit: limit }, 20000)
  ) {}

  async list(limit = 250): Promise<ProcessEntry[]> {
    const raw = await this.fetcher(limit);
    return (raw.processes ?? []).map((p) => {
      const prot = evaluateProcessProtection(p.name, p.pid);
      return {
        ...p,
        protected: prot.protected,
        protectedReason: prot.reason
      };
    });
  }

  async terminate(pid: number, processName: string): Promise<{ terminated: boolean; message: string }> {
    const prot = evaluateProcessProtection(processName, pid);
    if (prot.protected) {
      throw new Error(`PROCESS_PROTECTED: ${prot.reason}`);
    }
    const res = await runBinary('taskkill', ['/PID', String(pid), '/T'], { timeoutMs: 8000, encoding: 'oem' });
    if (res.exitCode !== 0) {
      throw new Error(
        sanitizeConsoleOutput(res.stderr) || `Não foi possível encerrar o PID ${pid} (código ${res.exitCode}).`
      );
    }
    this.logger?.info('processes', `Processo encerrado pelo usuário: ${processName} (PID ${pid})`);
    return { terminated: true, message: `Processo ${processName} (PID ${pid}) encerrado.` };
  }
}
