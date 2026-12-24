import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { runBinary, type AllowedBinary, type ExecOptions, type ExecResult } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type { ServiceAction, ServiceEntry, ServiceStartMode } from '@shared/types/management';

/**
 * Lista rigorosa de serviços essenciais do Windows e de segurança.
 * Nunca podem ser parados ou desativados pelo CoreShift.
 *
 * Adições v3.0.0 (Etapa 6):
 * - `gpsvc`: Cliente de Política de Grupo (impede aplicação de políticas e logon corporativo/local).
 * - `keyiso`: Isolamento de Chave CNG (essencial para criptografia, certificados e logon).
 * - `vaultsvc`: Gerenciador de Credenciais / Cofre do Windows.
 * - `bdesvc`: Serviço de Criptografia de Unidade de Disco BitLocker.
 * - `efs`: Sistema de Arquivos com Criptografia (EFS).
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
  'storageservice',
  // v3.0.0 Etapa 6 — segurança, criptografia e políticas do sistema
  'gpsvc',
  'keyiso',
  'vaultsvc',
  'bdesvc',
  'efs'
]);

const VALID_SERVICE_NAME = /^[A-Za-z0-9_.\-$]+$/;
const kvPrevServiceModeKey = (serviceName: string) => `service.prev_start_mode:${serviceName.toLowerCase()}`;

export type ServiceExecRunner = (
  binary: AllowedBinary,
  args: readonly string[],
  options?: ExecOptions
) => Promise<ExecResult>;

export interface RegisteredAntivirusProduct {
  displayName: string;
  pathToSignedProductExe: string | null;
}

export interface RawServiceEntry {
  name: string;
  displayName: string;
  state: string;
  startMode: ServiceStartMode;
  pathName: string | null;
  description: string | null;
  dependencies: string[];
}

export interface RawServicesPayload {
  services: RawServiceEntry[];
  antivirusProducts?: RegisteredAntivirusProduct[];
}

export interface ServiceManagerOptions {
  pollIntervalMs?: number;
  stateTimeoutMs?: number;
}

function extractDirPrefix(rawPath: string | null | undefined): string | null {
  if (!rawPath) return null;
  const cleaned = rawPath.trim().replace(/^"/, '').split('"')[0]!.split(' -')[0]!.trim();
  const lastSlash = Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/'));
  if (lastSlash <= 2) return null;
  return cleaned.slice(0, lastSlash).toLowerCase();
}

export function matchRegisteredAntivirus(
  service: Pick<RawServiceEntry, 'name' | 'displayName' | 'pathName'>,
  antivirusProducts: readonly RegisteredAntivirusProduct[]
): RegisteredAntivirusProduct | null {
  if (!antivirusProducts || antivirusProducts.length === 0) return null;
  const svcPathLower = (service.pathName ?? '').toLowerCase();
  const svcDisplayLower = service.displayName.toLowerCase();

  for (const av of antivirusProducts) {
    const avName = av.displayName?.trim();
    if (!avName) continue;
    const avDir = extractDirPrefix(av.pathToSignedProductExe);
    if (avDir && svcPathLower.includes(avDir)) {
      return av;
    }
    const firstWord = avName.split(/\s+/)[0]?.toLowerCase() ?? '';
    if (firstWord.length >= 4 && firstWord !== 'windows' && firstWord !== 'microsoft' && svcDisplayLower.includes(firstWord)) {
      return av;
    }
  }
  return null;
}

export function evaluateServiceProtection(
  name: string,
  service?: Pick<RawServiceEntry, 'name' | 'displayName' | 'pathName'>,
  antivirusProducts: readonly RegisteredAntivirusProduct[] = []
): { protected: boolean; reason: string | null } {
  const lower = name.toLowerCase();
  if (PROTECTED_SERVICE_NAMES.has(lower) || lower.startsWith('cbdhsvc') || lower.startsWith('wd')) {
    return {
      protected: true,
      reason: 'Serviço essencial de segurança, criptografia, políticas, rede, atualização ou núcleo do Windows.'
    };
  }
  if (service && antivirusProducts.length > 0) {
    const av = matchRegisteredAntivirus(service, antivirusProducts);
    if (av) {
      return {
        protected: true,
        reason: `Serviço de antivírus registrado no Windows (SecurityCenter2): ${av.displayName}.`
      };
    }
  }
  return { protected: false, reason: null };
}

export function parseScState(stdout: string): string {
  const match = stdout.match(/STATE\s*:\s*\d+\s+([A-Z_]+)/i);
  return match ? match[1]!.toUpperCase() : 'UNKNOWN';
}

export function parseScStartMode(stdout: string): { scArg: 'auto' | 'delayed-auto' | 'demand' | 'disabled'; label: ServiceStartMode } | null {
  if (/AUTO_START\s*\(DELAYED\)/i.test(stdout)) {
    return { scArg: 'delayed-auto', label: 'AutoDelayed' };
  }
  if (/AUTO_START/i.test(stdout)) {
    return { scArg: 'auto', label: 'Auto' };
  }
  if (/DEMAND_START/i.test(stdout)) {
    return { scArg: 'demand', label: 'Manual' };
  }
  if (/DISABLED/i.test(stdout)) {
    return { scArg: 'disabled', label: 'Disabled' };
  }
  return null;
}

export class ServiceManager {
  private lastAntivirusProducts: RegisteredAntivirusProduct[] = [];
  private readonly pollIntervalMs: number;
  private readonly stateTimeoutMs: number;

  constructor(
    private readonly logger?: AppLogger,
    private readonly fetcher: () => Promise<RawServicesPayload> = () =>
      runScriptJson<RawServicesPayload>('services-list', {}, 25000),
    private readonly execFn: ServiceExecRunner = runBinary,
    private readonly db?: CoreDatabase,
    private readonly sleepFn: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    options: ServiceManagerOptions = {}
  ) {
    this.pollIntervalMs = options.pollIntervalMs ?? 400;
    this.stateTimeoutMs = options.stateTimeoutMs ?? 15_000;
  }

  async list(): Promise<ServiceEntry[]> {
    const raw = await this.fetcher();
    const avProducts = raw.antivirusProducts ?? [];
    this.lastAntivirusProducts = avProducts;
    return (raw.services ?? []).map((s) => {
      const prot = evaluateServiceProtection(s.name, s, avProducts);
      const prev = this.db?.getKvState<{ scArg: string; label: ServiceStartMode }>(kvPrevServiceModeKey(s.name));
      return {
        ...s,
        protected: prot.protected,
        protectedReason: prot.reason,
        previousStartMode: prev?.label ?? null
      };
    });
  }

  private async queryServiceState(serviceName: string): Promise<string> {
    const res = await this.execFn('sc', ['query', serviceName], { timeoutMs: 8000, encoding: 'oem' });
    if (res.exitCode !== 0) return 'UNKNOWN';
    return parseScState(res.stdout);
  }

  private async waitForState(serviceName: string, targetState: 'STOPPED' | 'RUNNING'): Promise<{ reached: boolean; lastState: string }> {
    const deadline = Date.now() + this.stateTimeoutMs;
    let lastState = 'UNKNOWN';
    while (true) {
      lastState = await this.queryServiceState(serviceName);
      if (lastState === targetState) {
        return { reached: true, lastState };
      }
      if (Date.now() >= deadline) {
        return { reached: false, lastState };
      }
      await this.sleepFn(this.pollIntervalMs);
    }
  }

  async control(serviceName: string, action: ServiceAction): Promise<{ ok: boolean; message: string }> {
    if (!VALID_SERVICE_NAME.test(serviceName)) {
      throw new Error('Nome de serviço inválido.');
    }
    const prot = evaluateServiceProtection(
      serviceName,
      { name: serviceName, displayName: serviceName, pathName: null },
      this.lastAntivirusProducts
    );
    if (prot.protected && action !== 'start') {
      throw new Error(`SERVICE_PROTECTED: ${prot.reason}`);
    }

    if (action === 'restart') {
      const stopRes = await this.execFn('sc', ['stop', serviceName], { timeoutMs: 10000, encoding: 'oem' });
      // 1062 = ERROR_SERVICE_NOT_ACTIVE (já estava parado)
      if (stopRes.exitCode !== 0 && stopRes.exitCode !== 1062) {
        throw new Error(
          sanitizeConsoleOutput(stopRes.stdout || stopRes.stderr) ||
            `Falha ao solicitar parada do serviço ${serviceName} (código ${stopRes.exitCode}).`
        );
      }

      const stopped = await this.waitForState(serviceName, 'STOPPED');
      if (!stopped.reached) {
        throw new Error(
          `O serviço ${serviceName} não atingiu o estado STOPPED dentro do prazo (estado atual: ${stopped.lastState}).`
        );
      }

      const startRes = await this.execFn('sc', ['start', serviceName], { timeoutMs: 10000, encoding: 'oem' });
      if (startRes.exitCode !== 0) {
        throw new Error(
          sanitizeConsoleOutput(startRes.stdout || startRes.stderr) ||
            `O serviço ${serviceName} foi parado, mas falhou ao iniciar novamente (código ${startRes.exitCode}).`
        );
      }

      const started = await this.waitForState(serviceName, 'RUNNING');
      if (!started.reached) {
        throw new Error(
          `O serviço ${serviceName} não confirmou o estado RUNNING após reiniciar (estado atual: ${started.lastState}).`
        );
      }

      this.logger?.info('services', `Serviço ${serviceName} reiniciado com confirmação STOPPED -> RUNNING.`);
      return { ok: true, message: `Serviço ${serviceName} reiniciado e em execução (RUNNING).` };
    }

    const isStartModeChange =
      action === 'set-manual' || action === 'set-auto' || action === 'set-auto-delayed' || action === 'set-disabled';

    let previousMode: { scArg: 'auto' | 'delayed-auto' | 'demand' | 'disabled'; label: ServiceStartMode } | null = null;
    if (isStartModeChange) {
      const qcRes = await this.execFn('sc', ['qc', serviceName], { timeoutMs: 8000, encoding: 'oem' });
      if (qcRes.exitCode === 0) {
        previousMode = parseScStartMode(qcRes.stdout);
      }
    }

    let args: string[];
    switch (action) {
      case 'start':
        args = ['start', serviceName];
        break;
      case 'stop':
        args = ['stop', serviceName];
        break;
      case 'set-manual':
        args = ['config', serviceName, 'start=', 'demand'];
        break;
      case 'set-auto':
        args = ['config', serviceName, 'start=', 'auto'];
        break;
      case 'set-auto-delayed':
        args = ['config', serviceName, 'start=', 'delayed-auto'];
        break;
      case 'set-disabled':
        args = ['config', serviceName, 'start=', 'disabled'];
        break;
    }

    const res = await this.execFn('sc', args, { timeoutMs: 10000, encoding: 'oem' });
    if (res.exitCode !== 0) {
      throw new Error(
        sanitizeConsoleOutput(res.stdout || res.stderr) ||
          `sc.exe falhou (código ${res.exitCode}; pode exigir privilégios administrativos).`
      );
    }

    if (isStartModeChange && previousMode && this.db) {
      this.db.setKvState(kvPrevServiceModeKey(serviceName), previousMode);
      this.db.recordOperation({
        id: `svc-mode-${Date.now()}-${serviceName}`,
        ts: Date.now(),
        kind: 'apply',
        optimizationIds: [`service:${serviceName}`],
        summary: `Serviço ${serviceName}: modo alterado de ${previousMode.label} via "${action}".`
      });
    }

    this.logger?.info('services', `Ação "${action}" executada no serviço ${serviceName}`);
    return { ok: true, message: `Ação "${action}" aplicada ao serviço ${serviceName}.` };
  }

  async restorePreviousStartMode(serviceName: string): Promise<{ ok: boolean; restoredMode: ServiceStartMode; message: string }> {
    if (!VALID_SERVICE_NAME.test(serviceName)) {
      throw new Error('Nome de serviço inválido.');
    }
    const prev = this.db?.getKvState<{ scArg: 'auto' | 'delayed-auto' | 'demand' | 'disabled'; label: ServiceStartMode }>(
      kvPrevServiceModeKey(serviceName)
    );
    if (!prev) {
      throw new Error(`Nenhum modo de inicialização anterior salvo para o serviço ${serviceName}.`);
    }

    const res = await this.execFn('sc', ['config', serviceName, 'start=', prev.scArg], {
      timeoutMs: 10000,
      encoding: 'oem'
    });
    if (res.exitCode !== 0) {
      throw new Error(
        sanitizeConsoleOutput(res.stdout || res.stderr) ||
          `Não foi possível restaurar o modo anterior do serviço ${serviceName} (código ${res.exitCode}).`
      );
    }

    this.db?.deleteKvState(kvPrevServiceModeKey(serviceName));
    this.db?.recordOperation({
      id: `svc-undo-${Date.now()}-${serviceName}`,
      ts: Date.now(),
      kind: 'revert',
      optimizationIds: [`service:${serviceName}`],
      summary: `Serviço ${serviceName}: modo de inicialização restaurado para ${prev.label}.`
    });

    return {
      ok: true,
      restoredMode: prev.label,
      message: `Modo de inicialização de ${serviceName} restaurado para ${prev.label}.`
    };
  }
}
