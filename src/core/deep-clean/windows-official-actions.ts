import { access, lstat } from 'node:fs/promises';
import path from 'node:path';
import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { isElevationRequiredError } from '@core/security/elevation-error';
import { runBinary, runLongBinary, type AllowedBinary, type ExecResult } from '@core/security/exec';
import { globalWindowsOpLock } from '@core/security/windows-op-lock';
import type { AppLogger } from '@core/storage/logger';
import type {
  WindowsOfficialActionId,
  WindowsOfficialActionResult,
  WindowsOfficialDiagnostics
} from '@shared/types/deep-clean';

export type { WindowsOfficialActionId, WindowsOfficialActionResult, WindowsOfficialDiagnostics };

export type OfficialCommandRunner = (
  binary: AllowedBinary,
  args: readonly string[],
  timeoutMs?: number
) => Promise<ExecResult>;

const defaultRunner: OfficialCommandRunner = (binary, args, timeoutMs = 120000) => {
  if (binary === 'dism') {
    return runLongBinary('dism', args, { encoding: 'oem', expectedDurationMs: 120_000 });
  }
  return runBinary(binary, args, { timeoutMs: Math.min(timeoutMs, 120000), encoding: binary === 'powershell' ? 'utf8' : 'oem' });
};

/**
 * Mecanismos oficiais do Windows para resíduos de componentes, rollback e Lixeira (Rodada 4.1).
 *
 * - Nunca exclui arquivos de WinSxS manualmente (usa exclusivamente DISM /StartComponentCleanup).
 * - Diferencia explicitamente DISM e Storage Sense de CompactOS (compressão de sistema).
 * - Informa perda definitiva de rollback antes de qualquer limpeza de Windows.old (via Storage Sense).
 */
export class WindowsOfficialCleanupService {
  constructor(
    private readonly logger?: AppLogger,
    private readonly runner: OfficialCommandRunner = defaultRunner,
    private readonly systemDriveRoot = process.env.SystemDrive ? `${process.env.SystemDrive}\\` : 'C:\\'
  ) {}

  async getDiagnostics(): Promise<WindowsOfficialDiagnostics> {
    const windowsOldPath = path.join(this.systemDriveRoot, 'Windows.old');
    let windowsOldPresent = false;
    try {
      await access(windowsOldPath);
      const st = await lstat(windowsOldPath);
      windowsOldPresent = st.isDirectory() && !st.isSymbolicLink();
    } catch {
      windowsOldPresent = false;
    }

    return {
      checkedAt: Date.now(),
      windowsOldPresent,
      windowsOldPath,
      windowsOldRollbackWarning:
        'Atenção: remover Windows.old elimina permanentemente a opção de voltar à versão anterior do Windows (rollback). Use o Sensor de Armazenamento oficial do Windows (Configurações > Sistema > Armazenamento > Arquivos temporários).',
      compactOsNote:
        'Nota técnica: DISM (/StartComponentCleanup) e Sensor de Armazenamento removem resíduos/componentes substituídos; já o CompactOS é um mecanismo separado de compressão de binários do sistema e não faz parte da limpeza de resíduos.',
      actions: [
        {
          id: 'dism-component-cleanup',
          title: 'Limpar componentes substituídos do Windows (DISM /StartComponentCleanup)',
          description:
            'Remove com segurança versões antigas substituídas do repositório de componentes (WinSxS) usando o utilitário oficial DISM.',
          mechanism: 'dism.exe /Online /Cleanup-Image /StartComponentCleanup',
          requiresAdmin: true,
          irreversible: true,
          sideEffectWarning:
            'Ação oficial irreversível (não apaga arquivos do WinSxS manualmente). Pode levar alguns minutos e exigir privilégio de Administrador.'
        },
        {
          id: 'recycle-bin-empty',
          title: 'Esvaziar Lixeira do usuário atual',
          description: 'Remove definitivamente os arquivos atualmente presentes na Lixeira usando o comando oficial do Windows.',
          mechanism: 'PowerShell Clear-RecycleBin -Force',
          requiresAdmin: false,
          irreversible: true,
          sideEffectWarning: 'Irreversível: todos os arquivos atualmente na Lixeira serão excluídos permanentemente.'
        }
      ]
    };
  }

  async runAction(
    actionId: WindowsOfficialActionId,
    confirmedIrreversible: boolean
  ): Promise<WindowsOfficialActionResult> {
    if (!confirmedIrreversible) {
      throw new Error('Esta ação oficial do Windows é irreversível e exige confirmação separada explícita.');
    }

    let res: ExecResult;
    if (actionId === 'dism-component-cleanup') {
      res = await globalWindowsOpLock.withLock(
        'deep-clean-dism',
        'Limpeza de componentes do Windows (DISM /StartComponentCleanup)',
        () => this.runner('dism', ['/Online', '/Cleanup-Image', '/StartComponentCleanup'])
      );
    } else if (actionId === 'recycle-bin-empty') {
      res = await this.runner(
        'powershell',
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '[Console]::OutputEncoding = [Text.Encoding]::UTF8; Clear-RecycleBin -Force -ErrorAction Stop'
        ],
        60000
      );
    } else {
      throw new Error(`Ação oficial não autorizada: ${String(actionId)}`);
    }

    const output = sanitizeConsoleOutput([res.stdout, res.stderr].filter(Boolean).join('\n'), 6000);
    const requiresAdmin = isElevationRequiredError(res.exitCode, output);
    const rebootRequired = res.exitCode === 3010;
    const ok = (res.exitCode === 0 || rebootRequired) && !requiresAdmin;

    const summary = requiresAdmin
      ? 'Esta ação exige que o CoreShift seja executado como Administrador.'
      : ok
        ? rebootRequired
          ? 'Ação oficial concluída com sucesso. Reinicie o computador para concluir a limpeza.'
          : 'Ação oficial concluída com sucesso.'
        : `Ação finalizada com código ${res.exitCode}. Revise a saída.`;

    this.logger?.info('deep-clean', `Ação oficial Windows (${actionId}): exit=${res.exitCode}, ok=${ok}`);
    return {
      actionId,
      ok,
      requiresAdmin,
      rebootRequired,
      summary,
      output,
      executedAt: Date.now()
    };
  }
}
