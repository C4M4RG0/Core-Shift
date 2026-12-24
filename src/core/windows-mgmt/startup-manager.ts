import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { runBinary, type AllowedBinary, type ExecOptions, type ExecResult } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
import type { AppLogger } from '@core/storage/logger';
import type { StartupEntry, StartupOrigin } from '@shared/types/management';

const PROTECTED_STARTUP_NAMES = new Set(['securityhealth', 'windowsdefender', 'coreshift']);
// eslint-disable-next-line no-control-regex
const INVALID_STARTUP_NAME_CHARS = /[\x00-\x1F\x7F\\]/;

export type StartupExecRunner = (
  binary: AllowedBinary,
  args: readonly string[],
  options?: ExecOptions
) => Promise<ExecResult>;

export interface RawStartupEntry {
  name: string;
  command: string;
  origin: StartupOrigin;
  location: string;
  enabled: boolean;
  requiresAdmin: boolean;
}

export function evaluateStartupProtection(name: string): { protected: boolean; reason: string | null } {
  if (PROTECTED_STARTUP_NAMES.has(name.toLowerCase())) {
    return { protected: true, reason: 'Item essencial de segurança ou do próprio CoreShift.' };
  }
  return { protected: false, reason: null };
}

export class StartupManager {
  constructor(
    private readonly logger?: AppLogger,
    private readonly fetcher: () => Promise<{ items: RawStartupEntry[] }> = () =>
      runScriptJson<{ items: RawStartupEntry[] }>('startup-list', {}, 15000),
    private readonly execFn: StartupExecRunner = runBinary
  ) {}

  async list(): Promise<StartupEntry[]> {
    const raw = await this.fetcher();
    return (raw.items ?? []).map((item) => {
      const prot = evaluateStartupProtection(item.name);
      return {
        id: `${item.origin}:${item.name}`,
        ...item,
        protected: prot.protected,
        protectedReason: prot.reason
      };
    });
  }

  /**
   * Habilita ou desabilita um item de HKCU\...\Run usando o mecanismo oficial
   * `StartupApproved\Run` (mesmo usado pelo Gerenciador de Tarefas do Windows),
   * sem apagar a entrada original. Aceita nomes válidos do Windows inclusive com acentos.
   */
  async setEnabled(name: string, origin: StartupOrigin, enabled: boolean): Promise<{ ok: boolean }> {
    const prot = evaluateStartupProtection(name);
    if (prot.protected && !enabled) {
      throw new Error(`STARTUP_PROTECTED: ${prot.reason}`);
    }
    if (origin !== 'hkcu-run') {
      throw new Error(
        'A alteração automática suporta apenas itens de inicialização do usuário (HKCU\\...\\Run). Itens de máquina (HKLM) ou pasta comum exigem elevação administrativa.'
      );
    }
    if (!name.trim() || name.length > 255 || INVALID_STARTUP_NAME_CHARS.test(name)) {
      throw new Error('Nome de item de inicialização inválido.');
    }

    // 12 bytes: 02 00... = habilitado; 03 00... = desabilitado
    const hexData = enabled ? '020000000000000000000000' : '030000000000000000000000';
    const key = 'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
    const res = await this.execFn('reg', ['add', key, '/v', name, '/t', 'REG_BINARY', '/d', hexData, '/f'], {
      timeoutMs: 8000,
      encoding: 'oem'
    });
    if (res.exitCode !== 0) {
      throw new Error(
        sanitizeConsoleOutput(res.stderr) || `Falha ao atualizar estado de inicialização (código ${res.exitCode}).`
      );
    }
    this.logger?.info('startup', `Item de inicialização "${name}" ${enabled ? 'habilitado' : 'desabilitado'}`);
    return { ok: true };
  }
}
