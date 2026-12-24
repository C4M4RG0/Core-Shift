import { runBinary } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
import { isConfirmedInternalBusType, normalizeBusTypeLabel } from '@core/security/volume-safety';
import type { MaintenanceOpStatus } from '@shared/types/maintenance';

export interface RawWindowsVolumeInfo {
  osSystemDrive: string | null;
  volumeId: string | null;
  fileSystem: string | null;
  driveType: number | null;
  busType: string | null;
  isReadOnly: boolean | null;
  error: string | null;
}

export interface ValidatedWindowsVolume {
  valid: boolean;
  drive: string | null;
  volumeId: string | null;
  fileSystem: string | null;
  busType: string | null;
  reason: string | null;
}

const VALID_DRIVE_RX = /^[A-Z]:$/;

export function normalizeDriveLetter(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  return VALID_DRIVE_RX.test(cleaned) ? cleaned : null;
}

/**
 * Valida estritamente o volume do Windows comparando a variável de ambiente `SystemDrive`
 * com a fonte do sistema (`Win32_OperatingSystem.SystemDrive`) e conferindo os atributos
 * exclusivamente desse volume. Nunca recorre a `C:` como alternativa.
 */
export function validateWindowsVolumeTarget(
  envSystemDrive: string | null | undefined,
  vol: RawWindowsVolumeInfo | null | undefined
): ValidatedWindowsVolume {
  const envDrive = normalizeDriveLetter(envSystemDrive);
  if (!envDrive) {
    return {
      valid: false,
      drive: null,
      volumeId: null,
      fileSystem: null,
      busType: null,
      reason: 'Variável SystemDrive ausente, vazia ou inválida. CHKDSK bloqueado por segurança.'
    };
  }

  if (!vol) {
    return {
      valid: false,
      drive: envDrive,
      volumeId: null,
      fileSystem: null,
      busType: null,
      reason: 'Não foi possível confirmar a unidade do Windows pela fonte do sistema (Win32_OperatingSystem).'
    };
  }

  const osDrive = normalizeDriveLetter(vol.osSystemDrive);
  if (!osDrive) {
    return {
      valid: false,
      drive: envDrive,
      volumeId: null,
      fileSystem: null,
      busType: null,
      reason: 'Win32_OperatingSystem.SystemDrive indisponível ou inválido. CHKDSK bloqueado.'
    };
  }

  if (osDrive !== envDrive) {
    return {
      valid: false,
      drive: null,
      volumeId: null,
      fileSystem: null,
      busType: null,
      reason: `Divergência entre SystemDrive (${envDrive}) e Win32_OperatingSystem.SystemDrive (${osDrive}). CHKDSK bloqueado.`
    };
  }

  const volumeId = vol.volumeId?.trim() || null;
  if (!volumeId) {
    return {
      valid: false,
      drive: osDrive,
      volumeId: null,
      fileSystem: vol.fileSystem ?? null,
      busType: vol.busType ?? null,
      reason: `Identificador do volume ${osDrive} não identificado. CHKDSK bloqueado.`
    };
  }

  // DriveType: 2 = Removable, 3 = Local Fixed Disk, 4 = Network, 5 = CD-ROM
  if (vol.driveType !== null && vol.driveType !== 3) {
    return {
      valid: false,
      drive: osDrive,
      volumeId,
      fileSystem: vol.fileSystem ?? null,
      busType: vol.busType ?? null,
      reason: `O volume ${osDrive} não é um disco interno fixo (DriveType=${vol.driveType}). CHKDSK bloqueado.`
    };
  }
  const rawBus = vol.busType?.trim() ?? null;
  if (rawBus && !isConfirmedInternalBusType(rawBus)) {
    const label = normalizeBusTypeLabel(rawBus) ?? rawBus;
    return {
      valid: false,
      drive: osDrive,
      volumeId,
      fileSystem: vol.fileSystem ?? null,
      busType: label,
      reason: `O volume ${osDrive} possui barramento não confirmado como disco interno fixo (${label}). CHKDSK bloqueado.`
    };
  }

  const fsUpper = vol.fileSystem?.trim().toUpperCase() ?? null;
  if (!fsUpper || fsUpper === 'RAW') {
    return {
      valid: false,
      drive: osDrive,
      volumeId,
      fileSystem: vol.fileSystem ?? null,
      busType: vol.busType ?? null,
      reason: `Sistema de arquivos RAW ou não identificado em ${osDrive}. CHKDSK bloqueado.`
    };
  }

  if (vol.isReadOnly === true) {
    return {
      valid: false,
      drive: osDrive,
      volumeId,
      fileSystem: vol.fileSystem ?? null,
      busType: vol.busType ?? null,
      reason: `O volume ${osDrive} está em modo somente leitura. CHKDSK bloqueado.`
    };
  }

  return {
    valid: true,
    drive: osDrive,
    volumeId,
    fileSystem: vol.fileSystem,
    busType: vol.busType ?? null,
    reason: null
  };
}

/** Consulta somente leitura da unidade do Windows via script PowerShell embutido. */
export async function fetchWindowsVolumeInfo(): Promise<RawWindowsVolumeInfo> {
  return runScriptJson<RawWindowsVolumeInfo>('windows-volume-info', {}, 15000);
}

/**
 * Leitura estritamente somente leitura de `HKLM\...\Session Manager\BootExecute` via `reg query`.
 * NUNCA altera `BootExecute`.
 */
export async function readBootExecuteEntries(): Promise<string[] | null> {
  try {
    const res = await runBinary(
      'reg',
      ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager', '/v', 'BootExecute'],
      { timeoutMs: 10000, encoding: 'oem' }
    );
    if (res.exitCode !== 0) return null;
    const match = res.stdout.match(/BootExecute\s+REG_MULTI_SZ\s+([^\r\n]+)/i);
    if (!match?.[1]) return [];
    return match[1]
      .split(/\\0/g)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return null;
  }
}

/**
 * Comprova agendamento do CHKDSK no próximo boot de forma independente do idioma:
 * exige uma nova entrada de `autocheck`/`autochk` em `BootExecute` que não existia antes.
 */
export function hasChkdskBootScheduleChange(
  before: readonly string[] | null,
  after: readonly string[] | null
): boolean {
  if (!before || !after) return false;
  const beforeSet = new Set(before.map((s) => s.trim().toLowerCase()));
  return after.some((entry) => {
    const norm = entry.trim().toLowerCase();
    return !beforeSet.has(norm) && /\bautochk\b/i.test(norm);
  });
}

export interface ChkdskInterpretation {
  status: MaintenanceOpStatus;
  summary: string;
  error: string | null;
  /** True apenas quando /scan termina com código 0 (nenhum erro encontrado). */
  scanClean: boolean;
  /** True quando chkdsk /f encerra sem comprovação de agendamento em BootExecute. */
  scheduleUnconfirmed?: boolean;
  /** Comando manual sugerido para cópia pelo usuário em terminal como Administrador. */
  manualCommand?: string | null;
}

/**
 * Interpreta os códigos de saída documentados pela Microsoft para `chkdsk`
 * em conjunto com o modo (`/scan` vs `/f`) e evidência independente de idioma em `BootExecute`.
 */
export function interpretChkdskResult(params: {
  mode: 'scan' | 'fix';
  drive: string;
  exitCode: number;
  bootScheduleProven: boolean;
}): ChkdskInterpretation {
  const { mode, drive, exitCode, bootScheduleProven } = params;

  if (exitCode === 5 || exitCode === 740) {
    const msg = 'Exige execução como Administrador para verificar ou reparar o volume.';
    return { status: 'failed', summary: msg, error: msg, scanClean: false };
  }

  if (mode === 'fix') {
    const manualCommand = `chkdsk ${drive} /f`;
    if (bootScheduleProven) {
      return {
        status: 'scheduled-reboot',
        summary: `Reparação do volume ${drive} agendada para a próxima reinicialização (confirmado em BootExecute). Reinicie manualmente quando desejar.`,
        error: null,
        scanClean: false,
        scheduleUnconfirmed: false,
        manualCommand: null
      };
    }
    if (exitCode === 0) {
      return {
        status: 'success',
        summary: `Nenhum erro encontrado no volume ${drive} (código 0). Agendamento não confirmado.`,
        error: null,
        scanClean: true,
        scheduleUnconfirmed: true,
        manualCommand
      };
    }
    if (exitCode === 1) {
      return {
        status: 'success',
        summary: `Erros encontrados e corrigidos no volume ${drive} (código 1).`,
        error: null,
        scanClean: false,
        scheduleUnconfirmed: false,
        manualCommand: null
      };
    }
    if (exitCode === 2) {
      return {
        status: 'success',
        summary: `Limpeza de disco concluída no volume ${drive} com /f (código 2).`,
        error: null,
        scanClean: false,
        scheduleUnconfirmed: false,
        manualCommand: null
      };
    }
    if (exitCode === 3) {
      return {
        status: 'inconclusive',
        summary: `Não foi possível verificar ou corrigir o volume ${drive} (código 3). Agendamento não confirmado.`,
        error: null,
        scanClean: false,
        scheduleUnconfirmed: true,
        manualCommand
      };
    }
    const errMsg = `chkdsk /f encerrou com código ${exitCode}. Agendamento não confirmado.`;
    return {
      status: 'failed',
      summary: errMsg,
      error: errMsg,
      scanClean: false,
      scheduleUnconfirmed: true,
      manualCommand
    };
  }

  // mode === 'scan'
  if (exitCode === 0) {
    return {
      status: 'success',
      summary: `Nenhum erro encontrado na verificação online de ${drive} (código 0).`,
      error: null,
      scanClean: true
    };
  }
  if (exitCode === 1) {
    return {
      status: 'success',
      summary: `Erros encontrados e corrigidos em ${drive} (código 1).`,
      error: null,
      scanClean: false
    };
  }
  if (exitCode === 2) {
    return {
      status: 'inconclusive',
      summary: `Limpeza de disco pendente ou não realizada por falta de /f em ${drive} (código 2).`,
      error: null,
      scanClean: false
    };
  }
  if (exitCode === 3) {
    return {
      status: 'inconclusive',
      summary: `Não foi possível verificar ou corrigir o volume ${drive} (código 3).`,
      error: null,
      scanClean: false
    };
  }
  const errMsg = `chkdsk /scan encerrou com código ${exitCode}.`;
  return { status: 'failed', summary: errMsg, error: errMsg, scanClean: false };
}
