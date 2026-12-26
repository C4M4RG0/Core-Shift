import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { isElevationRequiredError } from '@core/security/elevation-error';
import { runBinary, runLongBinary, spawnDetachedBinary, type AllowedBinary, type ExecOptions, type ExecResult } from '@core/security/exec';
import { globalWindowsOpLock } from '@core/security/windows-op-lock';
import type { AppLogger } from '@core/storage/logger';
import type {
  IntegrityCheckKind,
  IntegrityCheckResult,
  TrimStatusReport
} from '@shared/types/v050';

export type ToolsBinaryRunner = (
  binary: AllowedBinary,
  args: readonly string[],
  options?: ExecOptions
) => Promise<ExecResult>;

export class ToolsService {
  constructor(
    private readonly logger?: AppLogger,
    private readonly runner: ToolsBinaryRunner = runBinary
  ) {}

  async checkTrim(): Promise<TrimStatusReport> {
    const res = await this.runner('fsutil', ['behavior', 'query', 'DisableDeleteNotify'], {
      timeoutMs: 10000,
      encoding: 'oem'
    });
    const raw = cleanText([res.stdout, res.stderr].filter(Boolean).join('\n'));
    return parseTrimOutput(raw);
  }

  /**
   * Executa verificações somente leitura de integridade do Windows (SFC /verifyonly, DISM /CheckHealth ou /ScanHealth).
   * Nunca modifica arquivos do sistema automaticamente.
   */
  async runIntegrityCheck(kind: IntegrityCheckKind): Promise<IntegrityCheckResult> {
    const label =
      kind === 'sfc-verify'
        ? 'Verificação SFC (/verifyonly)'
        : kind === 'dism-check'
          ? 'Verificação DISM (/CheckHealth)'
          : 'Verificação DISM (/ScanHealth)';
    const lockHandle = globalWindowsOpLock.acquire(`tools:${kind}`, label);
    try {
      const started = Date.now();
      let binary: 'sfc' | 'dism';
      let args: string[];

      if (kind === 'sfc-verify') {
        binary = 'sfc';
        args = ['/verifyonly'];
      } else if (kind === 'dism-check') {
        binary = 'dism';
        args = ['/Online', '/Cleanup-Image', '/CheckHealth'];
      } else {
        binary = 'dism';
        args = ['/Online', '/Cleanup-Image', '/ScanHealth'];
      }

      const res =
        this.runner === runBinary
          ? await runLongBinary(binary, args, { encoding: 'oem', expectedDurationMs: 120_000 })
          : await this.runner(binary, args, { timeoutMs: 120000, encoding: 'oem' });
      const durationMs = Date.now() - started;
      const output = cleanText([res.stdout, res.stderr].filter(Boolean).join('\n'));
      const requiresAdmin = isElevationRequiredError(res.exitCode, output);
      const ok = res.exitCode === 0 && !requiresAdmin;

      let summary: string;
      if (requiresAdmin) {
        summary = 'Esta verificação exige que o CoreShift seja executado como Administrador.';
      } else if (ok) {
        summary = 'Verificação concluída sem erros críticos reportados pelo utilitário do Windows.';
      } else {
        summary = `Verificação finalizada com código ${res.exitCode}. Revise a saída detalhada abaixo.`;
      }

      this.logger?.info('tools', `Integridade (${kind}): exit=${res.exitCode}, requiresAdmin=${requiresAdmin}, ${durationMs}ms`);
      return {
        kind,
        ok,
        requiresAdmin,
        exitCode: res.exitCode,
        summary,
        output: output.slice(0, 12000),
        durationMs,
        checkedAt: Date.now()
      };
    } finally {
      lockHandle.release();
    }
  }

  /**
   * Reinicia o Windows Explorer de forma explícita e controlada (sem shell)
   * após ajustes de preferências do Explorador ou da Barra de Tarefas.
   */
  async restartExplorer(): Promise<{ restarted: boolean; message: string }> {
    await runBinary('taskkill', ['/F', '/IM', 'explorer.exe'], { timeoutMs: 8000, encoding: 'oem' });
    spawnDetachedBinary('explorer', []);
    this.logger?.info('tools', 'Windows Explorer reiniciado a pedido explícito do usuário.');
    return {
      restarted: true,
      message: 'Windows Explorer reiniciado. As alterações de interface devem estar visíveis.'
    };
  }
}

export function parseTrimOutput(raw: string): TrimStatusReport {
  const ntfsMatch = raw.match(/NTFS\s+DisableDeleteNotify\s*=\s*(\d+)/i);
  const refsMatch = raw.match(/ReFS\s+DisableDeleteNotify\s*=\s*(\d+)/i);
  const genericMatch = !ntfsMatch ? raw.match(/DisableDeleteNotify\s*=\s*(\d+)/i) : null;

  const ntfsVal = ntfsMatch ? Number(ntfsMatch[1]) : genericMatch ? Number(genericMatch[1]) : null;
  const refsVal = refsMatch ? Number(refsMatch[1]) : null;

  return {
    checkedAt: Date.now(),
    // 0 = TRIM habilitado; 1 = TRIM desabilitado
    ntfsTrimEnabled: ntfsVal === null ? null : ntfsVal === 0,
    refsTrimEnabled: refsVal === null ? null : refsVal === 0,
    rawOutput: raw
  };
}

function cleanText(raw: string): string {
  return sanitizeConsoleOutput(raw, 12000);
}
