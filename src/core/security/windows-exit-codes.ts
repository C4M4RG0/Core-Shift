import type { IntegrityCheckResult } from '@shared/types/v050';
import { isElevationRequiredError } from './elevation-error';

/**
 * Normalização e interpretação documentada de códigos de saída do Windows (Win32 / HRESULT)
 * para WinGet, DISM e SFC.
 *
 * Referência oficial WinGet:
 * https://github.com/microsoft/winget-cli/blob/master/doc/windows/package-manager/winget/returnCodes.md
 *
 * No Node.js no Windows, códigos HRESULT negativos (ex.: `0x8A150014` = `-1978335212`)
 * são entregues como inteiros sem sinal de 32 bits (`2316632084`). `normalizeWin32ExitCode`
 * converte para inteiro assinado de 32 bits (`code | 0`) para comparações confiáveis.
 */

export function normalizeWin32ExitCode(code: number): number {
  if (!Number.isFinite(code)) return -1;
  return code | 0;
}

/** Códigos oficiais documentados do WinGet (Microsoft winget-cli returnCodes.md). */
export const WINGET_EXIT_CODES = {
  SUCCESS: 0,
  REBOOT_REQUIRED_WIN32: 3010,                 // ERROR_SUCCESS_REBOOT_REQUIRED
  REBOOT_INITIATED_WIN32: 1641,                // ERROR_SUCCESS_REBOOT_INITIATED
  UAC_CANCELLED: 1223,                         // ERROR_CANCELLED
  NO_APPLICABLE_INSTALLER: -1978335216,        // 0x8A150010 (APPINSTALLER_CLI_ERROR_NO_APPLICABLE_INSTALLER)
  NO_APPLICATIONS_FOUND: -1978335212,          // 0x8A150014 (APPINSTALLER_CLI_ERROR_NO_APPLICATIONS_FOUND)
  UPDATE_NOT_APPLICABLE: -1978335189,          // 0x8A15002B (APPINSTALLER_CLI_ERROR_UPDATE_NOT_APPLICABLE)
  PACKAGE_AGREEMENTS_NOT_ACCEPTED: -1978335167, // 0x8A150041 (APPINSTALLER_CLI_ERROR_PACKAGE_AGREEMENTS_NOT_ACCEPTED)
  SOURCE_AGREEMENTS_NOT_ACCEPTED: -1978335162, // 0x8A150046 (APPINSTALLER_CLI_ERROR_SOURCE_AGREEMENTS_NOT_ACCEPTED)
  INSTALL_REBOOT_REQUIRED_TO_FINISH: -1978334967, // 0x8A150109 (instalado; reinicie para concluir)
  INSTALL_REBOOT_REQUIRED_FOR_INSTALL: -1978334966, // 0x8A15010A (falhou; reinicie e tente novamente)
  INSTALL_REBOOT_INITIATED: -1978334965,       // 0x8A15010B (PC vai reiniciar para concluir)
  USER_CANCELLED: -1978334964,                 // 0x8A15010C (APPINSTALLER_CLI_ERROR_INSTALL_CANCELLED_BY_USER)
  ALREADY_INSTALLED: -1978334963,              // 0x8A15010D (APPINSTALLER_CLI_ERROR_INSTALL_ALREADY_INSTALLED)
  NEWER_VERSION_INSTALLED: -1978334962         // 0x8A15010E (APPINSTALLER_CLI_ERROR_INSTALL_DOWNGRADE)
} as const;

export type WinGetExitKind =
  | 'success'
  | 'reboot-required'
  | 'reboot-initiated'
  | 'failed-reboot-required'
  | 'cancelled'
  | 'already-installed'
  | 'newer-version-installed'
  | 'already-up-to-date'
  | 'no-applicable-installer'
  | 'not-found'
  | 'agreements-required'
  | 'unknown-error';

export interface WinGetExitInterpretation {
  kind: WinGetExitKind;
  normalizedCode: number;
  rebootRequired: boolean;
  isFailure: boolean;
  message: string;
}

const WINGET_REBOOT_SUCCESS_SET = new Set<number>([
  WINGET_EXIT_CODES.REBOOT_REQUIRED_WIN32,
  WINGET_EXIT_CODES.REBOOT_INITIATED_WIN32,
  WINGET_EXIT_CODES.INSTALL_REBOOT_REQUIRED_TO_FINISH,
  WINGET_EXIT_CODES.INSTALL_REBOOT_INITIATED
]);

export function isWinGetRebootRequired(exitCode: number): boolean {
  return WINGET_REBOOT_SUCCESS_SET.has(normalizeWin32ExitCode(exitCode));
}

export function isWinGetUpdateNotApplicable(exitCode: number): boolean {
  return normalizeWin32ExitCode(exitCode) === WINGET_EXIT_CODES.UPDATE_NOT_APPLICABLE;
}

export function isWinGetNoApplicationsFound(exitCode: number): boolean {
  return normalizeWin32ExitCode(exitCode) === WINGET_EXIT_CODES.NO_APPLICATIONS_FOUND;
}

export function isWinGetAgreementsNotAccepted(exitCode: number, output = ''): boolean {
  const norm = normalizeWin32ExitCode(exitCode);
  if (
    norm === WINGET_EXIT_CODES.PACKAGE_AGREEMENTS_NOT_ACCEPTED ||
    norm === WINGET_EXIT_CODES.SOURCE_AGREEMENTS_NOT_ACCEPTED
  ) {
    return true;
  }
  return /accept.*agreements|aceita.*termos|source agreements|package agreements/i.test(output);
}

/**
 * Interpreta de forma única e documentada qualquer código de saída do WinGet
 * (com ou sem sinal de 32 bits), retornando estado e mensagem específica.
 */
export function interpretWinGetExitCode(exitCode: number, output = ''): WinGetExitInterpretation {
  const norm = normalizeWin32ExitCode(exitCode);

  switch (norm) {
    case WINGET_EXIT_CODES.SUCCESS:
      return {
        kind: 'success',
        normalizedCode: norm,
        rebootRequired: false,
        isFailure: false,
        message: 'Operação concluída pelo WinGet.'
      };
    case WINGET_EXIT_CODES.REBOOT_REQUIRED_WIN32:
    case WINGET_EXIT_CODES.INSTALL_REBOOT_REQUIRED_TO_FINISH:
      return {
        kind: 'reboot-required',
        normalizedCode: norm,
        rebootRequired: true,
        isFailure: false,
        message: 'Instalado; reinicie o computador para concluir a operação.'
      };
    case WINGET_EXIT_CODES.REBOOT_INITIATED_WIN32:
    case WINGET_EXIT_CODES.INSTALL_REBOOT_INITIATED:
      return {
        kind: 'reboot-initiated',
        normalizedCode: norm,
        rebootRequired: true,
        isFailure: false,
        message: 'O computador será reiniciado para concluir a operação.'
      };
    case WINGET_EXIT_CODES.INSTALL_REBOOT_REQUIRED_FOR_INSTALL:
      return {
        kind: 'failed-reboot-required',
        normalizedCode: norm,
        rebootRequired: false,
        isFailure: true,
        message: 'A instalação falhou porque há uma reinicialização pendente; reinicie o computador e tente novamente.'
      };
    case WINGET_EXIT_CODES.USER_CANCELLED:
    case WINGET_EXIT_CODES.UAC_CANCELLED:
      return {
        kind: 'cancelled',
        normalizedCode: norm,
        rebootRequired: false,
        isFailure: true,
        message: 'Operação cancelada pelo usuário ou elevação (UAC) recusada.'
      };
    case WINGET_EXIT_CODES.ALREADY_INSTALLED:
      return {
        kind: 'already-installed',
        normalizedCode: norm,
        rebootRequired: false,
        isFailure: false,
        message: 'Outra versão deste aplicativo já está instalada neste computador.'
      };
    case WINGET_EXIT_CODES.NEWER_VERSION_INSTALLED:
      return {
        kind: 'newer-version-installed',
        normalizedCode: norm,
        rebootRequired: false,
        isFailure: false,
        message: 'Já existe uma versão mais recente instalada neste computador.'
      };
    case WINGET_EXIT_CODES.UPDATE_NOT_APPLICABLE:
      return {
        kind: 'already-up-to-date',
        normalizedCode: norm,
        rebootRequired: false,
        isFailure: false,
        message: 'Esta atualização não é aplicável ou o aplicativo já está atualizado.'
      };
    case WINGET_EXIT_CODES.NO_APPLICABLE_INSTALLER:
      return {
        kind: 'no-applicable-installer',
        normalizedCode: norm,
        rebootRequired: false,
        isFailure: true,
        message: 'Nenhum instalador aplicável foi encontrado para este sistema.'
      };
    case WINGET_EXIT_CODES.NO_APPLICATIONS_FOUND:
      return {
        kind: 'not-found',
        normalizedCode: norm,
        rebootRequired: false,
        isFailure: true,
        message: 'Nenhum aplicativo correspondente foi encontrado na fonte do WinGet.'
      };
    case WINGET_EXIT_CODES.PACKAGE_AGREEMENTS_NOT_ACCEPTED:
      return {
        kind: 'agreements-required',
        normalizedCode: norm,
        rebootRequired: false,
        isFailure: true,
        message: 'O WinGet exige aceite explícito dos termos do pacote antes de prosseguir.'
      };
    case WINGET_EXIT_CODES.SOURCE_AGREEMENTS_NOT_ACCEPTED:
      return {
        kind: 'agreements-required',
        normalizedCode: norm,
        rebootRequired: false,
        isFailure: true,
        message: 'O WinGet exige aceite explícito dos termos da fonte antes de prosseguir.'
      };
    default:
      if (isWinGetAgreementsNotAccepted(norm, output)) {
        return {
          kind: 'agreements-required',
          normalizedCode: norm,
          rebootRequired: false,
          isFailure: true,
          message: 'O WinGet exige aceite explícito dos termos do pacote ou da fonte antes de prosseguir.'
        };
      }
      return {
        kind: 'unknown-error',
        normalizedCode: norm,
        rebootRequired: false,
        isFailure: true,
        message: `O WinGet retornou código ${exitCode}.`
      };
  }
}

export interface SfcInterpretation {
  status: 'success' | 'reboot-required' | 'inconclusive' | 'failed';
  summary: string;
  error: string | null;
}

const SFC_ADMIN_RX =
  /voc[eê\uFFFD?]\s+(?:precisa|deve)\s+ser\s+um\s+administrador|you\s+must\s+be\s+an\s+administrator\s+running\s+a\s+console\s+session/i;
const SFC_PENDING_REBOOT_RX =
  /h[aá\uFFFD?]\s+um[a]?\s+repar[oa](?:[cç\uFFFD?][aã\uFFFD?]o)?\s+de\s+sistema\s+pendente|[eé\uFFFD?]\s+preciso\s+reinicializar\s+o\s+computador\s+para\s+concluir|system\s+repair\s+pending\s+which\s+requires\s+reboot/i;
const SFC_BUSY_RX =
  /h[aá\uFFFD?]\s+outro\s+servi[cç\uFFFD?]o\s+ou\s+opera[cç\uFFFD?][aã\uFFFD?]o\s+de\s+reparo\s+em\s+execu[cç\uFFFD?][aã\uFFFD?]o|another\s+servicing\s+or\s+repair\s+operation\s+is\s+currently\s+running/i;
const SFC_SERVICE_START_FAIL_RX =
  /n[aã\uFFFD?]o\s+p[oô\uFFFD?]de\s+iniciar\s+o\s+servi[cç\uFFFD?]o\s+de\s+reparo|could\s+not\s+start\s+the\s+repair\s+service/i;
const SFC_METADATA_CORRUPT_RX =
  /metadados\s+do\s+componente\s+est[aã\uFFFD?]o\s+corrompidos|component\s+metadata\s+is\s+corrupted/i;
const SFC_UNFIXED_RX =
  /n[aã\uFFFD?]o\s+conseguiu\s+corrigir\s+alguns\s+deles|unable\s+to\s+fix\s+some\s+of\s+them/i;
const SFC_CLEAN_OR_REPAIRED_RX =
  /n[aã\uFFFD?]o\s+encontrou\s+nenhuma\s+viola[cç\uFFFD?][aã\uFFFD?]o\s+de\s+integridade|did\s+not\s+find\s+any\s+integrity\s+violations|reparou\s+com\s+[eê\uFFFD?]xito|successfully\s+repaired\s+them/i;

function normalizeToolOutput(raw: string): string {
  // Remove bytes NUL de saídas UTF-16LE decodificadas em blocos e normaliza espaços
  // eslint-disable-next-line no-control-regex
  return raw.replace(/\u0000/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Interpreta saída e código de saída do `sfc /scannow` em português e inglês.
 * - Normaliza saídas UTF-16LE quebradas em blocos (bytes NUL).
 * - Detecta falta de Administrador ("Você precisa ser um administrador..."), reparo pendente,
 *   serviço ocupado, falha ao iniciar serviço de reparo e metadados corrompidos (recomendando DISM).
 * - Código 0 sem texto ou sem confirmação reconhecida retorna `inconclusive` (nunca `success`).
 */
export function interpretSfcResult(exitCode: number, output: string): SfcInterpretation {
  const normalized = normalizeToolOutput(output);

  if (isElevationRequiredError(exitCode, normalized) || SFC_ADMIN_RX.test(normalized)) {
    const msg = 'Exige execução como Administrador.';
    return { status: 'failed', summary: msg, error: msg };
  }
  if (SFC_PENDING_REBOOT_RX.test(normalized) || exitCode === 3010) {
    return {
      status: 'reboot-required',
      summary: 'Há um reparo de sistema pendente; reinicialize o computador para concluir a operação.',
      error: null
    };
  }
  if (SFC_BUSY_RX.test(normalized)) {
    const msg =
      'Há outro serviço ou operação de reparo em execução atualmente. Aguarde concluir e tente novamente.';
    return { status: 'failed', summary: msg, error: msg };
  }
  if (SFC_SERVICE_START_FAIL_RX.test(normalized)) {
    const msg =
      'A Proteção de Recursos do Windows não pôde iniciar o serviço de reparo (TrustedInstaller).';
    return { status: 'failed', summary: msg, error: msg };
  }
  if (SFC_METADATA_CORRUPT_RX.test(normalized)) {
    const msg =
      'Os metadados do componente do Windows estão corrompidos e o SFC não pode garantir a integridade. Execute o DISM (/RestoreHealth) primeiro.';
    return { status: 'failed', summary: msg, error: msg };
  }
  if (SFC_UNFIXED_RX.test(normalized)) {
    const msg =
      'O SFC encontrou arquivos corrompidos, mas não conseguiu corrigir alguns deles. Consulte o log CBS.log.';
    return { status: 'failed', summary: msg, error: msg };
  }
  if (exitCode === 0) {
    if (normalized && SFC_CLEAN_OR_REPAIRED_RX.test(normalized)) {
      return {
        status: 'success',
        summary: 'Verificação e reparo de arquivos protegidos concluídos.',
        error: null
      };
    }
    return {
      status: 'inconclusive',
      summary: 'SFC encerrou com código 0 sem confirmação reconhecida na saída. Revise os detalhes abaixo.',
      error: null
    };
  }
  const err = `SFC encerrou com código ${exitCode}.`;
  return { status: 'failed', summary: err, error: err };
}

export type IntegrityInterpretation = Pick<IntegrityCheckResult, 'status' | 'summary' | 'recommendMaintenance'>;

const SFC_CLEAN_RX =
  /n[aã\uFFFD?]o\s+encontrou\s+nenhuma\s+viola[cç\uFFFD?][aã\uFFFD?]o\s+de\s+integridade|did\s+not\s+find\s+any\s+integrity\s+violations/i;
// "encontrou violações" só vale sem a negação antes ("não encontrou violações..., mas não pode garantir")
const SFC_VIOLATIONS_RX =
  /(?<!n[aã\uFFFD?]o\s)encontrou\s+viola[cç\uFFFD?][oõ\uFFFD?]es\s+de\s+integridade|\bfound\s+integrity\s+violations/i;
const DISM_CLEAN_RX =
  /nenhuma\s+corrup[cç\uFFFD?][aã\uFFFD?]o\s+de\s+reposit[oó\uFFFD?]rio\s+de\s+componentes\s+detectada|no\s+component\s+store\s+corruption\s+detected/i;
const DISM_REPAIRABLE_RX =
  /reposit[oó\uFFFD?]rio\s+de\s+componentes\s+[eé\uFFFD?]\s+repar[aá\uFFFD?]vel|component\s+store\s+is\s+repairable/i;
const DISM_UNREPAIRABLE_RX =
  /reposit[oó\uFFFD?]rio\s+de\s+componentes\s+n[aã\uFFFD?]o\s+pode\s+ser\s+reparado|component\s+store\s+(?:cannot\s+be\s+repaired|is\s+not\s+repairable)/i;

const REQUIRES_ADMIN: IntegrityInterpretation = {
  status: 'requires-admin',
  summary: 'Esta verificação exige que o CoreShift seja executado como Administrador.',
  recommendMaintenance: false
};

/**
 * Interpreta `sfc /verifyonly`. O texto prevalece sobre o código: o SFC pode encontrar
 * violações e ainda assim encerrar com 0. Sem confirmação reconhecida, é `inconclusive`.
 */
export function interpretSfcVerifyResult(exitCode: number, output: string): IntegrityInterpretation {
  const text = normalizeToolOutput(output);
  if (isElevationRequiredError(exitCode, text) || SFC_ADMIN_RX.test(text)) return REQUIRES_ADMIN;
  if (SFC_METADATA_CORRUPT_RX.test(text)) {
    return {
      status: 'issues-found',
      summary:
        'O SFC não pode garantir a integridade porque os metadados de componentes do Windows estão corrompidos. Repare a imagem (DISM) pela Manutenção do sistema e verifique de novo.',
      recommendMaintenance: true
    };
  }
  if (SFC_VIOLATIONS_RX.test(text)) {
    return {
      status: 'issues-found',
      summary:
        'O SFC encontrou violações de integridade em arquivos protegidos. Nada foi alterado. Repare primeiro com o DISM e depois com o SFC, pela Manutenção do sistema.',
      recommendMaintenance: true
    };
  }
  if (exitCode === 0 && SFC_CLEAN_RX.test(text)) {
    return {
      status: 'healthy',
      summary: 'O SFC não encontrou nenhuma violação de integridade.',
      recommendMaintenance: false
    };
  }
  // Reparo pendente, serviço ocupado e falha ao iniciar o serviço seguem a mesma regra do /scannow
  const base = interpretSfcResult(exitCode, output);
  if (base.status === 'success' || base.status === 'inconclusive') return inconclusive('SFC');
  return { status: base.status, summary: base.summary, recommendMaintenance: false };
}

/** Interpreta `DISM /CheckHealth` e `/ScanHealth`, que encerram com 0 mesmo quando há corrupção. */
export function interpretDismHealthResult(exitCode: number, output: string): IntegrityInterpretation {
  const text = normalizeToolOutput(output);
  if (isElevationRequiredError(exitCode, text)) return REQUIRES_ADMIN;
  if (DISM_UNREPAIRABLE_RX.test(text)) {
    return {
      status: 'unrepairable',
      summary:
        'O DISM informou que a imagem do Windows está corrompida e não pode ser reparada. Faça backup dos seus arquivos e considere reinstalar o Windows mantendo os arquivos, com a mídia oficial da Microsoft.',
      recommendMaintenance: false
    };
  }
  if (DISM_REPAIRABLE_RX.test(text)) {
    return {
      status: 'issues-found',
      summary:
        'O DISM encontrou corrupção na imagem do Windows, e ela pode ser reparada. Nada foi alterado. Use "Reparar imagem do Windows" na Manutenção do sistema.',
      recommendMaintenance: true
    };
  }
  if (exitCode === 3010) {
    return {
      status: 'reboot-required',
      summary: 'Há uma reinicialização pendente. Reinicie o computador e verifique de novo.',
      recommendMaintenance: false
    };
  }
  if (exitCode !== 0) {
    return {
      status: 'failed',
      summary: `O DISM não concluiu a verificação (código ${exitCode}). Revise a saída detalhada abaixo.`,
      recommendMaintenance: false
    };
  }
  if (!DISM_CLEAN_RX.test(text)) return inconclusive('DISM');
  return {
    status: 'healthy',
    summary: 'O DISM não detectou corrupção na imagem do Windows.',
    recommendMaintenance: false
  };
}

function inconclusive(tool: 'SFC' | 'DISM'): IntegrityInterpretation {
  return {
    status: 'inconclusive',
    summary: `O ${tool} terminou sem uma conclusão que o CoreShift reconheça. Isso não confirma que o Windows está íntegro; revise a saída detalhada abaixo.`,
    recommendMaintenance: false
  };
}
