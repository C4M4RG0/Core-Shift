import { isElevationRequiredError } from './elevation-error';

/**
 * Normalização e interpretação documentada de códigos de saída do Windows (Win32 / HRESULT)
 * para WinGet, DISM e SFC.
 *
 * No Node.js no Windows, códigos HRESULT negativos (ex.: `0x8A150014` = `-1978335212`)
 * são entregues como inteiros sem sinal de 32 bits (`2316632084`). `normalizeWin32ExitCode`
 * converte para inteiro assinado de 32 bits (`code | 0`) para comparações confiáveis.
 */

export function normalizeWin32ExitCode(code: number): number {
  if (!Number.isFinite(code)) return -1;
  return code | 0;
}

/** Códigos oficiais documentados do WinGet (Microsoft winget-cli AppInstallerErrors.h). */
export const WINGET_EXIT_CODES = {
  SUCCESS: 0,
  REBOOT_REQUIRED_WIN32: 3010,           // ERROR_SUCCESS_REBOOT_REQUIRED
  REBOOT_INITIATED_WIN32: 1641,          // ERROR_SUCCESS_REBOOT_INITIATED
  INSTALLER_REBOOT_REQUIRED: -1978334962, // 0x8A15010E (APPINSTALLER_CLI_ERROR_INSTALL_REBOOT_REQUIRED_FOR_INSTALL)
  UPDATE_NOT_APPLICABLE: -1978335189,    // 0x8A15002B (APPINSTALLER_CLI_ERROR_UPDATE_NOT_APPLICABLE — NÃO é reinicialização!)
  NO_APPLICATIONS_FOUND: -1978335212,    // 0x8A150014 (APPINSTALLER_CLI_ERROR_NO_APPLICATIONS_FOUND)
  NO_APPLICABLE_UPGRADE: -1978335190,    // 0x8A15002A (APPINSTALLER_CLI_ERROR_NO_APPLICABLE_INSTALLER)
  PACKAGE_AGREEMENTS_NOT_ACCEPTED: -1978335202, // 0x8A15001E
  USER_CANCELLED: -1978335225,           // 0x8A150007
  UAC_CANCELLED: 1223                    // ERROR_CANCELLED
} as const;

const WINGET_REBOOT_SET = new Set<number>([
  WINGET_EXIT_CODES.REBOOT_REQUIRED_WIN32,
  WINGET_EXIT_CODES.REBOOT_INITIATED_WIN32,
  WINGET_EXIT_CODES.INSTALLER_REBOOT_REQUIRED
]);

export function isWinGetRebootRequired(exitCode: number): boolean {
  return WINGET_REBOOT_SET.has(normalizeWin32ExitCode(exitCode));
}

export function isWinGetUpdateNotApplicable(exitCode: number): boolean {
  const norm = normalizeWin32ExitCode(exitCode);
  return norm === WINGET_EXIT_CODES.UPDATE_NOT_APPLICABLE;
}

export function isWinGetNoApplicationsFound(exitCode: number): boolean {
  return normalizeWin32ExitCode(exitCode) === WINGET_EXIT_CODES.NO_APPLICATIONS_FOUND;
}

export function isWinGetAgreementsNotAccepted(exitCode: number, output = ''): boolean {
  if (normalizeWin32ExitCode(exitCode) === WINGET_EXIT_CODES.PACKAGE_AGREEMENTS_NOT_ACCEPTED) {
    return true;
  }
  return /accept.*agreements|aceita.*termos|source agreements|package agreements/i.test(output);
}

export interface SfcInterpretation {
  status: 'success' | 'reboot-required' | 'inconclusive' | 'failed';
  summary: string;
  error: string | null;
}

const SFC_ADMIN_RX =
  /voc[eê]\s+deve\s+ser\s+um\s+administrador|you\s+must\s+be\s+an\s+administrator\s+running\s+a\s+console\s+session/i;
const SFC_UNFIXED_RX =
  /n[aã]o\s+conseguiu\s+corrigir\s+alguns\s+deles|unable\s+to\s+fix\s+some\s+of\s+them/i;
const SFC_CLEAN_OR_REPAIRED_RX =
  /n[aã]o\s+encontrou\s+nenhuma\s+viola[cç][aã]o\s+de\s+integridade|did\s+not\s+find\s+any\s+integrity\s+violations|reparou\s+com\s+[eê]xito|successfully\s+repaired\s+them/i;

/**
 * Interpreta saída e código de saída do `sfc /scannow` em português e inglês.
 * - Detecta falta de Administrador mesmo quando `sfc.exe` retorna código 1.
 * - Nunca trata "não conseguiu corrigir alguns deles" como sucesso, mesmo com código 0.
 * - Quando o código é 0 mas a saída não traz mensagem reconhecida, retorna `inconclusive`.
 */
export function interpretSfcResult(exitCode: number, output: string): SfcInterpretation {
  if (isElevationRequiredError(exitCode, output) || SFC_ADMIN_RX.test(output)) {
    const msg = 'Exige execução como Administrador.';
    return { status: 'failed', summary: msg, error: msg };
  }
  if (exitCode === 3010) {
    return {
      status: 'reboot-required',
      summary: 'Reparo concluído; reinicialização necessária para finalizar alterações.',
      error: null
    };
  }
  if (SFC_UNFIXED_RX.test(output)) {
    const msg =
      'O SFC encontrou arquivos corrompidos, mas não conseguiu corrigir alguns deles. Consulte o log CBS.log.';
    return { status: 'failed', summary: msg, error: msg };
  }
  if (exitCode === 0) {
    if (!output.trim() || SFC_CLEAN_OR_REPAIRED_RX.test(output)) {
      return {
        status: 'success',
        summary: 'Verificação e reparo de arquivos protegidos concluídos.',
        error: null
      };
    }
    return {
      status: 'inconclusive',
      summary: 'SFC encerrou com código 0, mas a saída não trouxe confirmação reconhecida. Revise os detalhes abaixo.',
      error: null
    };
  }
  const err = `SFC encerrou com código ${exitCode}.`;
  return { status: 'failed', summary: err, error: err };
}
