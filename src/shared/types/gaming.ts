/**
 * Tipos do Modo Gaming (v0.4.0).
 * Nunca modifica sistemas anticheat ou arquivos protegidos de jogos.
 */

export type GamePlatform = 'steam' | 'epic' | 'xbox' | 'gog' | 'ea' | 'ubisoft' | 'battlenet';

export type GpuPreferenceMode = 'default' | 'power-saving' | 'high-performance';

export interface GameProfile {
  gameId: string;
  gameName: string;
  platform: GamePlatform;
  executablePath: string | null;
  gpuPreference: GpuPreferenceMode;
  preferredPowerPlanGuid: string | null;
  notes: string | null;
  updatedAt: number;
}

export interface GameProfileInput {
  gameId: string;
  gameName: string;
  platform: GamePlatform;
  executablePath?: string | null;
  gpuPreference: GpuPreferenceMode;
  preferredPowerPlanGuid?: string | null;
  notes?: string | null;
}

export interface DetectedGame {
  id: string;
  name: string;
  platform: GamePlatform;
  installDir: string | null;
  executablePath: string | null;
  gpuPreference: GpuPreferenceMode;
  profile: GameProfile | null;
}

export interface PowerPlanOption {
  guid: string;
  name: string;
  active: boolean;
}

export interface GamingStatusReport {
  checkedAt: number;
  gameModeEnabled: boolean | null;
  gameDvrEnabled: boolean | null;
  hagsEnabled: boolean | null;
  powerPlans: PowerPlanOption[];
  activePowerPlanGuid: string | null;
  previousPowerPlanGuid: string | null;
  games: DetectedGame[];
  platformsScanned: Array<{ platform: GamePlatform; count: number }>;
}

export interface BottleneckAnalysis {
  status: 'balanced' | 'cpu-bound' | 'gpu-bound' | 'memory-pressure' | 'insufficient-data';
  headline: string;
  detail: string;
  avgCpuPct: number | null;
  avgGpuPct: number | null;
  avgRamPct: number | null;
  samplesUsed: number;
}
