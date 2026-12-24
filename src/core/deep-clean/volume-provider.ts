import { constants as fsConstants } from 'node:fs';
import { access, lstat } from 'node:fs/promises';
import { runBinary } from '@core/security/exec';
import { isKnownExternalBusType, normalizeBusTypeLabel } from '@core/security/volume-safety';
import type { DeepCleanVolumeInfo } from '@shared/types/deep-clean';

export type DeepCleanVolumeProvider = () => Promise<DeepCleanVolumeInfo[]>;

interface RawCimVolume {
  DeviceID?: string;
  VolumeName?: string | null;
  FileSystem?: string | null;
  Size?: number | string | null;
  FreeSpace?: number | string | null;
  DriveType?: number | null;
  VolumeSerialNumber?: string | null;
  BusType?: string | number | null;
}

export function normalizeDriveLetter(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/[\\/]+$/, '');
  if (/^[A-Z]:$/.test(cleaned)) return cleaned;
  if (/^[A-Z]$/.test(cleaned)) return `${cleaned}:`;
  return null;
}

export function extractDriveLetterFromPath(targetPath: string): string | null {
  const clean = targetPath.replace(/^\\\\\?\\/, '').trim();
  const match = /^([A-Za-z]:)/.exec(clean);
  return match ? match[1]!.toUpperCase() : null;
}

export function getSystemDriveLetter(): string {
  return normalizeDriveLetter(process.env.SystemDrive || 'C:') ?? 'C:';
}

function toSafeNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return null;
}

/**
 * Enumera volumes elegíveis no Windows (fixos e removíveis) via CIM somente leitura,
 * atribuindo identidade estável baseada em VolumeSerialNumber (independente da letra).
 */
export async function listWindowsVolumes(): Promise<DeepCleanVolumeInfo[]> {
  const sysDrive = getSystemDriveLetter();
  const volumes: DeepCleanVolumeInfo[] = [];

  try {
    const res = await runBinary(
      'powershell',
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $busMap = @{}; try { $disks = @{}; Get-CimInstance -Namespace root/Microsoft/Windows/Storage -ClassName MSFT_Disk -Property Number,BusType -ErrorAction Stop | ForEach-Object { $disks[$_.Number] = $_.BusType }; Get-CimInstance -Namespace root/Microsoft/Windows/Storage -ClassName MSFT_Partition -Property DriveLetter,DiskNumber -ErrorAction Stop | ForEach-Object { if ($_.DriveLetter) { $l = ([string]$_.DriveLetter).Trim().ToUpperInvariant(); if ($disks.ContainsKey($_.DiskNumber)) { $busMap[$l] = $disks[$_.DiskNumber] } } } } catch {}; $v = @(Get-CimInstance -ClassName Win32_LogicalDisk -Filter 'DriveType=2 OR DriveType=3' -ErrorAction SilentlyContinue | ForEach-Object { $dl = if ($_.DeviceID) { $_.DeviceID.Substring(0,1).ToUpperInvariant() } else { '' }; [PSCustomObject]@{ DeviceID=$_.DeviceID; VolumeName=$_.VolumeName; FileSystem=$_.FileSystem; Size=$_.Size; FreeSpace=$_.FreeSpace; DriveType=$_.DriveType; VolumeSerialNumber=$_.VolumeSerialNumber; BusType=if($busMap.ContainsKey($dl)){$busMap[$dl]}else{$null} } }); $v | ConvertTo-Json -Compress"
      ],
      { timeoutMs: 8000, encoding: 'utf8' }
    );

    const trimmed = res.stdout.trim();
    if (res.exitCode === 0 && trimmed.length > 0 && trimmed !== 'null') {
      const parsed = JSON.parse(trimmed) as RawCimVolume | RawCimVolume[];
      const list = Array.isArray(parsed) ? parsed : [parsed];

      for (const item of list) {
        const letter = item.DeviceID ? normalizeDriveLetter(item.DeviceID) : null;
        if (!letter) continue;

        const rootPath = `${letter}\\`;
        let accessible = false;
        let statusNote: string | null = null;
        let rootDev = 0n;

        try {
          await access(rootPath, fsConstants.R_OK);
          const st = await lstat(rootPath, { bigint: true });
          rootDev = st.dev;
          accessible = true;
        } catch (err) {
          const code = (err as NodeJS.ErrnoException)?.code;
          accessible = false;
          statusNote =
            code === 'EACCES' || code === 'EPERM'
              ? 'Sem permissão de leitura neste volume.'
              : 'Volume indisponível ou mídia não inserida.';
        }

        const serial = typeof item.VolumeSerialNumber === 'string' ? item.VolumeSerialNumber.trim().toUpperCase() : '';
        const volumeId = serial
          ? `vol-${serial}`
          : `vol-dev-${letter.slice(0, 1)}-${rootDev.toString()}`;

        const driveType =
          item.DriveType === 3 ? 'fixed' : item.DriveType === 2 ? 'removable' : 'other';
        const busType = normalizeBusTypeLabel(item.BusType);
        const isExternal = driveType === 'removable' || isKnownExternalBusType(busType);

        volumes.push({
          volumeId,
          letter,
          label: item.VolumeName && item.VolumeName.trim().length > 0 ? item.VolumeName.trim() : null,
          fileSystem: item.FileSystem && item.FileSystem.trim().length > 0 ? item.FileSystem.trim() : null,
          totalBytes: toSafeNumber(item.Size),
          freeBytes: toSafeNumber(item.FreeSpace),
          driveType,
          busType,
          isExternal,
          isSystemVolume: letter === sysDrive,
          accessible,
          statusNote
        });
      }
    }
  } catch {
    // fallback abaixo
  }

  if (volumes.length === 0) {
    // Fallback mínimo para a unidade do sistema
    const rootPath = `${sysDrive}\\`;
    let accessible = false;
    let rootDev = 0n;
    let statusNote: string | null = null;
    try {
      await access(rootPath, fsConstants.R_OK);
      const st = await lstat(rootPath, { bigint: true });
      rootDev = st.dev;
      accessible = true;
    } catch {
      statusNote = 'Volume do sistema inacessível.';
    }
    volumes.push({
      volumeId: `vol-sys-${sysDrive.slice(0, 1)}-${rootDev.toString()}`,
      letter: sysDrive,
      label: 'Sistema',
      fileSystem: null,
      totalBytes: null,
      freeBytes: null,
      driveType: 'fixed',
      isSystemVolume: true,
      accessible,
      statusNote
    });
  }

  volumes.sort((a, b) => {
    if (a.isSystemVolume !== b.isSystemVolume) return a.isSystemVolume ? -1 : 1;
    return a.letter.localeCompare(b.letter);
  });

  return volumes;
}
