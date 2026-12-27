import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { runBinary, type AllowedBinary, type ExecOptions, type ExecResult } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import { OriginalValueStore, originalNotSaved } from '@core/storage/original-value';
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

interface SavedStartMode {
  scArg: 'auto' | 'delayed-auto' | 'demand' | 'disabled';
  label: ServiceStartMode;
}

function isSavedStartMode(value: unknown): value is SavedStartMode {
  const v = value as Partial<SavedStartMode> | null;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v.label === 'string' &&
    ['auto', 'delayed-auto', 'demand', 'disabled'].includes(v.scArg as string)
  );
}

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
  /** Ausente = leitura não confirmada: lista vazia não prova que não há serviços. */
  servicesStatus?: 'ok' | 'failed';
  antivirusProducts?: RegisteredAntivirusProduct[];
  /** `unavailable` = Windows sem `SecurityCenter2` (ex.: edições de servidor). */
  antivirusStatus?: 'ok' | 'unavailable' | 'failed';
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

const SC_STATE_BY_CODE: Record<string, string> = {
  '1': 'STOPPED',
  '2': 'START_PENDING',
  '3': 'STOP_PENDING',
  '4': 'RUNNING',
  '5': 'CONTINUE_PENDING',
  '6': 'PAUSE_PENDING',
  '7': 'PAUSED'
};

/**
 * Lê o estado retornado por `sc query` sem depender do rótulo traduzido (`STATE` / `ESTADO` / `ZUSTAND`),
 * usando o número e a constante fixa Win32 (`1  STOPPED`, `4  RUNNING`, etc.).
 */
export function parseScState(stdout: string): string {
  const match = stdout.match(
    /:\s*([1-7])\s+(STOPPED|START_PENDING|STOP_PENDING|RUNNING|CONTINUE_PENDING|PAUSE_PENDING|PAUSED)\b/i
  );
  if (match) {
    return match[2]!.toUpperCase();
  }
  const codeOnly = stdout.match(/:\s*([1-7])\s+\S+/);
  const mapped = codeOnly ? SC_STATE_BY_CODE[codeOnly[1]!] : undefined;
  if (mapped) {
    return mapped;
  }
  return 'UNKNOWN';
}

/**
 * Lê o modo de inicialização de `sc qc` pelo número e pela constante Win32 do próprio campo,
 * sem depender do rótulo traduzido nem casar com nomes ou caminhos que contenham as mesmas palavras.
 */
export function parseScStartMode(stdout: string): SavedStartMode | null {
  const match = /:\s*(?:2\s+(AUTO_START)(\s*\(DELAYED\))?|3\s+(DEMAND_START)|4\s+(DISABLED))(?=\s|$)/i.exec(stdout);
  if (!match) return null;
  if (match[1]) {
    return match[2] ? { scArg: 'delayed-auto', label: 'AutoDelayed' } : { scArg: 'auto', label: 'Auto' };
  }
  return match[3] ? { scArg: 'demand', label: 'Manual' } : { scArg: 'disabled', label: 'Disabled' };
}

export class ServiceManager {
  private readonly pollIntervalMs: number;
  private readonly stateTimeoutMs: number;
  private readonly originalModes: OriginalValueStore<SavedStartMode>;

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
    this.originalModes = new OriginalValueStore(db, 'o modo de inicialização original do serviço', isSavedStartMode);
  }

  async list(): Promise<ServiceEntry[]> {
    const raw = await this.fetcher();
    if (raw.servicesStatus === 'failed') {
      throw new Error('O Windows não respondeu à consulta da lista de serviços.');
    }
    const avProducts = raw.antivirusProducts ?? [];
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

  /** Modo atual segundo `sc qc`; `null` quando a consulta falha ou o modo não é reconhecido. */
  private async queryStartMode(serviceName: string): Promise<SavedStartMode | null> {
    try {
      const res = await this.execFn('sc', ['qc', serviceName], { timeoutMs: 8000, encoding: 'oem' });
      return res.exitCode === 0 ? parseScStartMode(res.stdout) : null;
    } catch {
      return null;
    }
  }

  private discardOriginalMode(serviceName: string): void {
    if (!this.originalModes.discard(kvPrevServiceModeKey(serviceName))) {
      this.logger?.warn('services', `Não foi possível limpar o modo original salvo de ${serviceName}`);
    }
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

  /**
   * Lê o serviço e os antivírus registrados, exigindo que as duas leituras tenham funcionado.
   * Dúvida nunca libera a ação: lista vazia, serviço ausente ou antivírus ilegível são recusados.
   */
  private async readVerifiedService(
    serviceName: string
  ): Promise<{ service: RawServiceEntry; antivirusProducts: RegisteredAntivirusProduct[] }> {
    const refuse = (reason: string): never => {
      throw new Error(
        `SERVICE_PROTECTION_UNVERIFIED: Ação recusada por segurança: não foi possível confirmar se "${serviceName}" pertence ao antivírus. ${reason}`
      );
    };
    let raw: RawServicesPayload;
    try {
      raw = await this.fetcher();
    } catch (err) {
      return refuse(`A consulta falhou (${err instanceof Error ? err.message : String(err)}).`);
    }
    if (raw.servicesStatus !== 'ok') return refuse('O Windows não informou a lista de serviços.');
    const service = raw.services.find((s) => s.name.toLowerCase() === serviceName.toLowerCase());
    if (!service) return refuse('O serviço não está na lista atual do Windows.');
    if (raw.antivirusStatus === 'unavailable') {
      return refuse('Esta edição do Windows não tem a Central de Segurança, que informa o antivírus instalado.');
    }
    if (raw.antivirusStatus !== 'ok') return refuse('O Windows não informou o antivírus registrado.');
    return { service, antivirusProducts: raw.antivirusProducts ?? [] };
  }

  async control(serviceName: string, action: ServiceAction): Promise<{ ok: boolean; message: string }> {
    if (!VALID_SERVICE_NAME.test(serviceName)) {
      throw new Error('Nome de serviço inválido.');
    }

    // 1. Verifica proteção estática (núcleo/segurança do Windows)
    const staticProt = evaluateServiceProtection(serviceName);
    if (staticProt.protected && action !== 'start') {
      throw new Error(`SERVICE_PROTECTED: ${staticProt.reason}`);
    }

    // 2. Para qualquer ação além de 'start', revalida metadados atuais + antivírus registrados no processo principal (fail-closed)
    if (action !== 'start') {
      const { service, antivirusProducts } = await this.readVerifiedService(serviceName);
      const liveProt = evaluateServiceProtection(serviceName, service, antivirusProducts);
      if (liveProt.protected) {
        throw new Error(`SERVICE_PROTECTED: ${liveProt.reason}`);
      }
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
        // A parada foi aceita mas não confirmou STOPPED no prazo: consulta de novo e tenta religar o serviço
        const currentCheck = await this.queryServiceState(serviceName);
        if (currentCheck !== 'RUNNING') {
          await this.execFn('sc', ['start', serviceName], { timeoutMs: 10000, encoding: 'oem' }).catch(() => {});
        }
        const finalState = await this.queryServiceState(serviceName);
        throw new Error(
          `O serviço ${serviceName} não confirmou parada (STOPPED) dentro do prazo; foi feita tentativa de religá-lo (estado final: ${finalState}).`
        );
      }

      const startRes = await this.execFn('sc', ['start', serviceName], { timeoutMs: 10000, encoding: 'oem' });
      if (startRes.exitCode !== 0) {
        const finalState = await this.queryServiceState(serviceName);
        throw new Error(
          sanitizeConsoleOutput(startRes.stdout || startRes.stderr) ||
            `O serviço ${serviceName} foi parado, mas falhou ao iniciar novamente (código ${startRes.exitCode}; estado final: ${finalState}).`
        );
      }

      const started = await this.waitForState(serviceName, 'RUNNING');
      if (!started.reached) {
        throw new Error(
          `O serviço ${serviceName} não confirmou o estado RUNNING após reiniciar (estado final: ${started.lastState}).`
        );
      }

      this.logger?.info('services', `Serviço ${serviceName} reiniciado com confirmação STOPPED -> RUNNING.`);
      return { ok: true, message: `Serviço ${serviceName} reiniciado e em execução (RUNNING).` };
    }

    const isStartModeChange =
      action === 'set-manual' || action === 'set-auto' || action === 'set-auto-delayed' || action === 'set-disabled';

    // Ler → salvar → confirmar → alterar. Duas mudanças seguidas preservam o primeiro original.
    let previousMode: SavedStartMode | null = null;
    let originalCreated = false;
    if (isStartModeChange) {
      previousMode = await this.queryStartMode(serviceName);
      if (!previousMode) {
        throw originalNotSaved(`Não foi possível identificar o modo de inicialização atual do serviço ${serviceName}.`);
      }
      originalCreated = this.originalModes.saveIfAbsent(kvPrevServiceModeKey(serviceName), previousMode).created;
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

    let res: ExecResult;
    try {
      res = await this.execFn('sc', args, { timeoutMs: 10000, encoding: 'oem' });
    } catch (err) {
      // Sem resposta, a mudança pode ter ocorrido: só descarta o original se o modo continuar igual
      if (originalCreated && (await this.queryStartMode(serviceName))?.scArg === previousMode?.scArg) {
        this.discardOriginalMode(serviceName);
      }
      throw err;
    }
    if (res.exitCode !== 0) {
      if (originalCreated) this.discardOriginalMode(serviceName);
      throw new Error(
        sanitizeConsoleOutput(res.stdout || res.stderr) ||
          `sc.exe falhou (código ${res.exitCode}; pode exigir privilégios administrativos).`
      );
    }

    if (action === 'stop') {
      const stopped = await this.waitForState(serviceName, 'STOPPED');
      if (!stopped.reached) {
        throw new Error(
          `A parada do serviço ${serviceName} foi solicitada, mas não foi confirmada no prazo (último estado: ${stopped.lastState}).`
        );
      }
    }

    if (previousMode) {
      this.db?.recordOperation({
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
    const prev = this.originalModes.read(kvPrevServiceModeKey(serviceName));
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

    const current = await this.queryStartMode(serviceName);
    if (current?.scArg !== prev.scArg) {
      throw new Error(
        `A restauração do serviço ${serviceName} não foi confirmada pelo Windows (modo atual: ${current?.label ?? 'desconhecido'}). O modo original continua salvo.`
      );
    }

    this.discardOriginalMode(serviceName);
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
