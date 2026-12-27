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

/** `failed` = nenhuma resposta; `partial` = só as seções listadas falharam. Loja não instalada não é falha. */
export interface GamesDetectionState {
  status: 'ok' | 'partial' | 'failed';
  failedSections: string[];
}

export interface GameProfileRemovalResult {
  deleted: boolean;
  gpuRestored: boolean;
  /** `shared` = mantida porque outro perfil usa o mesmo executável. */
  gpuState: 'restored' | 'shared' | 'none';
}

export interface GamingStatusReport {
  detection: GamesDetectionState;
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
