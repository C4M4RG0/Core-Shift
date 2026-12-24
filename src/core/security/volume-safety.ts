import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { stripExtendedPrefix } from '@core/deep-clean/path-expander';

/**
 * Política centralizada (allowlist fail-closed) de barramentos de disco internos fixos.
 *
 * Decisão documentada (v3.0.0 Etapa 2):
 * - Permitidos como disco interno fixo (junto com DriveType = 3):
 *   SATA (11), NVMe (17), ATA (3), ATAPI (2), SAS (10), SCSI (1),
 *   RAID (8 — arrays locais internos) e Storage Spaces (16 — pool local do Windows).
 * - Todo o resto — incluindo Unknown (0), 1394 (4), USB (7), iSCSI (9), SD (12),
 *   MMC (13), Virtual (14), File Backed Virtual (15) e valores desconhecidos —
 *   é tratado como NÃO confirmado e bloqueado por segurança (fail-closed).
 */
export const ALLOWED_INTERNAL_BUS_TYPES = new Set([
  'SATA',
  'NVME',
  'ATA',
  'ATAPI',
  'SAS',
  'SCSI',
  'RAID',
  'STORAGE SPACES',
  '1',  // SCSI
  '2',  // ATAPI
  '3',  // ATA
  '8',  // RAID
  '10', // SAS
  '11', // SATA
  '16', // Storage Spaces
  '17'  // NVMe
]);

export const KNOWN_EXTERNAL_BUS_TYPES = new Set([
  'USB',
  'SD',
  'MMC',
  '1394',
  '4',
  '7',
  '12',
  '13'
]);

export function normalizeBusTypeLabel(raw: string | number | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;
  switch (s.toUpperCase()) {
    case '0':
      return 'Unknown';
    case '1':
      return 'SCSI';
    case '2':
      return 'ATAPI';
    case '3':
      return 'ATA';
    case '4':
      return '1394';
    case '7':
      return 'USB';
    case '8':
      return 'RAID';
    case '9':
      return 'iSCSI';
    case '10':
      return 'SAS';
    case '11':
      return 'SATA';
    case '12':
      return 'SD';
    case '13':
      return 'MMC';
    case '14':
      return 'Virtual';
    case '15':
      return 'File Backed Virtual';
    case '16':
      return 'Storage Spaces';
    case '17':
      return 'NVMe';
    default:
      return s;
  }
}

export function isConfirmedInternalBusType(busType: string | null | undefined): boolean {
  if (!busType) return false;
  const norm = busType.trim().toUpperCase();
  return ALLOWED_INTERNAL_BUS_TYPES.has(norm);
}

export function isKnownExternalBusType(busType: string | null | undefined): boolean {
  if (!busType) return false;
  const norm = busType.trim().toUpperCase();
  return KNOWN_EXTERNAL_BUS_TYPES.has(norm);
}

export interface TempVolumeMeta {
  driveType: number | null;
  busType: string | null;
  osSystemDrive?: string | null;
}

export type TempVolumeResolver = (driveLetter: string) => Promise<TempVolumeMeta | null>;

export interface CleanupRootValidationResult {
  allowed: boolean;
  drive: string | null;
  isSecondaryInternalDrive: boolean;
  reason: string | null;
}

/**
 * Validação única fail-closed para qualquer raiz de limpeza (Limpeza assistida,
 * Manutenção do sistema e Deep Clean):
 * - bloqueia caminhos de rede (UNC \\servidor\pasta ou unidade mapeada DriveType=4);
 * - bloqueia raiz de volume (C:\, D:\);
 * - bloqueia qualquer unidade sem DriveType=3 (removível, rede, CD-ROM, desconhecido);
 * - usa allowlist de barramentos internos confirmados (SATA, NVMe, ATA, ATAPI, SAS, SCSI, RAID, Storage Spaces);
 * - bloqueia USB, iSCSI (9), Virtual (14), File Backed Virtual (15), Unknown (0) e qualquer outro barramento fora da allowlist;
 * - exceção única: a unidade confirmada do Windows continua permitida quando apenas `busType` está indisponível (`null`).
 */
export function validateCleanupRootPath(
  rawPath: string,
  volumeInfo: TempVolumeMeta | null,
  systemDrive = (process.env.SystemDrive || '').trim().toUpperCase()
): CleanupRootValidationResult {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { allowed: false, drive: null, isSecondaryInternalDrive: false, reason: 'Caminho TEMP vazio.' };
  }
  if (/^(\\\\|\/\/)/.test(trimmed)) {
    return {
      allowed: false,
      drive: null,
      isSecondaryInternalDrive: false,
      reason: 'Pasta em caminho de rede (UNC) bloqueada por segurança.'
    };
  }
  const driveMatch = trimmed.match(/^([A-Za-z]:)(?:[\\/]|$)/);
  if (!driveMatch?.[1]) {
    return {
      allowed: false,
      drive: null,
      isSecondaryInternalDrive: false,
      reason: 'Caminho sem letra de unidade local válida.'
    };
  }
  const drive = driveMatch[1].toUpperCase();
  if (/^[A-Za-z]:[\\/]*$/.test(trimmed)) {
    return {
      allowed: false,
      drive,
      isSecondaryInternalDrive: false,
      reason: `Pasta na raiz do volume ${drive}\\ bloqueada por segurança.`
    };
  }

  if (!volumeInfo || volumeInfo.driveType === null) {
    return {
      allowed: false,
      drive,
      isSecondaryInternalDrive: false,
      reason: `Não foi possível confirmar o tipo do disco (${drive}). Pasta bloqueada por segurança.`
    };
  }

  if (volumeInfo.driveType !== 3) {
    return {
      allowed: false,
      drive,
      isSecondaryInternalDrive: false,
      reason: `Pasta em volume não-fixo/removível ou de rede (${drive}, DriveType=${volumeInfo.driveType}) bloqueada por segurança.`
    };
  }

  const envSysDrive = /^[A-Z]:$/.test(systemDrive) ? systemDrive : null;
  const osSysDrive =
    volumeInfo.osSystemDrive && /^[A-Z]:$/.test(volumeInfo.osSystemDrive.trim().toUpperCase())
      ? volumeInfo.osSystemDrive.trim().toUpperCase()
      : null;
  const confirmedWindowsDrive =
    osSysDrive && (!envSysDrive || osSysDrive === envSysDrive) ? osSysDrive : envSysDrive;

  const rawBus = volumeInfo.busType?.trim() ?? null;
  if (!rawBus) {
    if (confirmedWindowsDrive && drive === confirmedWindowsDrive) {
      return {
        allowed: true,
        drive,
        isSecondaryInternalDrive: false,
        reason: null
      };
    }
    return {
      allowed: false,
      drive,
      isSecondaryInternalDrive: false,
      reason: `Não foi possível confirmar o tipo do disco (${drive}: barramento indisponível). Pasta bloqueada por segurança.`
    };
  }

  if (!isConfirmedInternalBusType(rawBus)) {
    const label = normalizeBusTypeLabel(rawBus) ?? rawBus;
    const isExt = isKnownExternalBusType(rawBus);
    return {
      allowed: false,
      drive,
      isSecondaryInternalDrive: false,
      reason: isExt
        ? `Pasta em disco externo/removível (${drive}, barramento ${label}) bloqueada por segurança.`
        : `Barramento não confirmado como disco interno fixo (${drive}, barramento ${label}). Pasta bloqueada por segurança.`
    };
  }

  return {
    allowed: true,
    drive,
    isSecondaryInternalDrive: Boolean(confirmedWindowsDrive && drive !== confirmedWindowsDrive),
    reason: null
  };
}

/**
 * Valida uma pasta raiz e também seu destino real (`realpath`), tratando erros
 * de resolução de forma fail-closed: somente `ENOENT` pode ser ignorado;
 * `EACCES`, `EPERM` ou qualquer outra falha bloqueiam a pasta.
 */
export async function validateCleanupRootWithRealpath(
  rawPath: string,
  resolveDrive: (drive: string) => Promise<TempVolumeMeta | null>,
  realpathFn: (p: string) => Promise<string> = (p) => realpath(p),
  systemDrive = (process.env.SystemDrive || '').trim().toUpperCase()
): Promise<CleanupRootValidationResult> {
  const trimmed = rawPath.trim();
  const initialDriveMatch = trimmed.match(/^([A-Za-z]:)(?:[\\/]|$)/);
  const initialVol = initialDriveMatch?.[1]
    ? await resolveDrive(initialDriveMatch[1].toUpperCase())
    : null;
  const initialCheck = validateCleanupRootPath(trimmed, initialVol, systemDrive);
  if (!initialCheck.allowed) return initialCheck;

  try {
    const resolvedReal = stripExtendedPrefix(await realpathFn(trimmed));
    if (resolvedReal.toLowerCase() !== stripExtendedPrefix(resolve(trimmed)).toLowerCase()) {
      const realDriveMatch = resolvedReal.match(/^([A-Za-z]:)(?:[\\/]|$)/);
      const realVol = realDriveMatch?.[1]
        ? await resolveDrive(realDriveMatch[1].toUpperCase())
        : null;
      return validateCleanupRootPath(resolvedReal, realVol, systemDrive);
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== 'ENOENT') {
      return {
        allowed: false,
        drive: initialCheck.drive,
        isSecondaryInternalDrive: false,
        reason: `Não foi possível resolver o caminho real da pasta (${code ?? 'erro de acesso'}). Pasta bloqueada por segurança.`
      };
    }
  }

  return initialCheck;
}
