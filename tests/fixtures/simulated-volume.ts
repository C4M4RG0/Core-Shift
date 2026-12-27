import type { TempVolumeResolver } from '@core/windows-mgmt/cleanup-manager';

/**
 * Disco interno simulado. A consulta real abre o PowerShell várias vezes, falha com o PC ocupado
 * e já é coberta em `temp-volume-protection-etapa1-v213.test.ts`.
 */
export const simulatedFixedVolume: TempVolumeResolver = async () => ({
  driveType: 3,
  busType: 'NVMe',
  osSystemDrive: process.env.SystemDrive ?? 'C:'
});
