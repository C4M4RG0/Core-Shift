import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { runBinary } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
import type { AppLogger } from '@core/storage/logger';
import type { ServiceAction, ServiceEntry, ServiceStartMode } from '@shared/types/management';

/**
 * Lista rigorosa de serviços essenciais do Windows e de segurança.
 * Nunca podem ser parados ou desativados pelo CoreShift.
 */
const PROTECTED_SERVICE_NAMES = new Set([
  'windefend',
  'wdnissvc',
  'securityhealthservice',
  'wscsvc',
  'mpssvc',
  'bfe',
  'wuauserv',
  'usosvc',
  'trustedinstaller',
  'bits',
  'cryptsvc',
  'rpcss',
  'rpceptmapper',
  'dcomlaunch',
  'eventlog',
  'plugplay',
  'power',
  'samss',
  'winmgmt',
  'dhcp',
  'dnscache',
  'nsi',
  'netman',
  'lanmanserver',
  'lanmanworkstation',
  'lsm',
  'brokerinfrastructure',
  'systemeventsbroker',
  'coremessagingregistrar',
  'profsvc',
  'userdatasvc',
  'audiosrv',
  'audioendpointbuilder',
  'schedule',
  'sppsvc',
  'vss',
  'storageservice'
]);

const VALID_SERVICE_NAME = /^[A-Za-z0-9_.\-$]+$/;

export interface RawServiceEntry {
  name: string;
  displayName: string;
  state: string;
  startMode: ServiceStartMode;
  pathName: string | null;
  description: string | null;
  dependencies: string[];
}

export function evaluateServiceProtection(name: string): { protected: boolean; reason: string | null } {
  const lower = name.toLowerCase();
  if (PROTECTED_SERVICE_NAMES.has(lower) || lower.startsWith('cbdhsvc') || lower.startsWith('wd')) {
    return {
      protected: true,
      reason: 'Serviço essencial de segurança, rede, atualização ou núcleo do Windows.'
    };
  }
  return { protected: false, reason: null };
}

export class ServiceManager {
  constructor(
    private readonly logger?: AppLogger,
    private readonly fetcher: () => Promise<{ services: RawServiceEntry[] }> = () =>
      runScriptJson<{ services: RawServiceEntry[] }>('services-list', {}, 25000)
  ) {}

  async list(): Promise<ServiceEntry[]> {
    const raw = await this.fetcher();
    return (raw.services ?? []).map((s) => {
      const prot = evaluateServiceProtection(s.name);
      return {
        ...s,
        protected: prot.protected,
        protectedReason: prot.reason
      };
    });
  }

  async control(serviceName: string, action: ServiceAction): Promise<{ ok: boolean; message: string }> {
    if (!VALID_SERVICE_NAME.test(serviceName)) {
      throw new Error('Nome de serviço inválido.');
    }
    const prot = evaluateServiceProtection(serviceName);
    if (prot.protected && action !== 'start') {
      throw new Error(`SERVICE_PROTECTED: ${prot.reason}`);
    }

    let args: string[];
    switch (action) {
      case 'start':
        args = ['start', serviceName];
        break;
      case 'stop':
        args = ['stop', serviceName];
        break;
      case 'restart': {
        await runBinary('sc', ['stop', serviceName], { timeoutMs: 10000, encoding: 'oem' });
        args = ['start', serviceName];
        break;
      }
      case 'set-manual':
        args = ['config', serviceName, 'start=', 'demand'];
        break;
      case 'set-auto':
        args = ['config', serviceName, 'start=', 'auto'];
        break;
      case 'set-disabled':
        args = ['config', serviceName, 'start=', 'disabled'];
        break;
    }

    const res = await runBinary('sc', args, { timeoutMs: 10000, encoding: 'oem' });
    if (res.exitCode !== 0) {
      throw new Error(
        sanitizeConsoleOutput(res.stdout || res.stderr) ||
          `sc.exe falhou (código ${res.exitCode}; pode exigir privilégios administrativos).`
      );
    }

    this.logger?.info('services', `Ação "${action}" executada no serviço ${serviceName}`);
    return { ok: true, message: `Ação "${action}" aplicada ao serviço ${serviceName}.` };
  }
}
