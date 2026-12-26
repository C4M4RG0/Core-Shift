import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { runBinary, type AllowedBinary, type ExecOptions, type ExecResult } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
import type { RegistryReader } from '@core/optimization-engine/registry-reader';
import type { RegistryWriter } from '@core/optimization-engine/registry-writer';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type {
  DetectedGame,
  GamePlatform,
  GameProfile,
  GameProfileInput,
  GamingStatusReport,
  GpuPreferenceMode,
  PowerPlanOption
} from '@shared/types/gaming';
export { analyzeBottleneck } from '@shared/lib/bottleneck';

const UUID_RX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const GPU_PREF_KEY = 'Software\\Microsoft\\DirectX\\UserGpuPreferences';
const ALL_PLATFORMS: readonly GamePlatform[] = ['steam', 'epic', 'xbox', 'gog', 'ea', 'ubisoft', 'battlenet'];
const KV_PREV_POWER_PLAN = 'gaming.previous_power_plan_guid';
const kvPrevGpuPrefKey = (gameId: string) => `gaming.prev_gpu_pref:${gameId}`;

export type GamingBinaryRunner = (
  binary: AllowedBinary,
  args: readonly string[],
  options?: ExecOptions
) => Promise<ExecResult>;

interface SavedGpuPrefState {
  executablePath: string;
  existed: boolean;
  rawValue: string | null;
}

export interface RawGamesDetectPayload {
  games: Array<{
    id: string;
    name: string;
    platform: GamePlatform;
    installDir: string | null;
    executablePath: string | null;
  }>;
  gpuPrefs: Record<string, string>;
  powerPlans: PowerPlanOption[];
}

/**
 * Mescla apenas o token `GpuPreference=N;` preservando todas as demais opções
 * já gravadas pelo Windows em `DirectX\UserGpuPreferences` (ex.: `AutoHDREnable`,
 * `DirectXUserGlobalSettings=SwapEffectUpgradeEnable=1;`).
 * Retorna `null` apenas quando o modo é `default` e não restam outras opções.
 */
export function mergeGpuPreferenceValue(
  existingRaw: string | null | undefined,
  mode: GpuPreferenceMode
): string | null {
  const tokens = (existingRaw ?? '')
    .split(';')
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !/^GpuPreference=\d+$/i.test(t));

  if (mode === 'high-performance') {
    tokens.push('GpuPreference=2');
  } else if (mode === 'power-saving') {
    tokens.push('GpuPreference=1');
  }

  if (tokens.length === 0) return null;
  return `${tokens.join(';')};`;
}

export class GamingService {
  private previousPowerPlanGuid: string | null = null;

  constructor(
    private readonly db: CoreDatabase,
    private readonly registryReader: RegistryReader,
    private readonly registryWriter: RegistryWriter,
    private readonly logger?: AppLogger,
    private readonly fetcher: () => Promise<RawGamesDetectPayload> = () =>
      runScriptJson<RawGamesDetectPayload>('games-detect', {}, 25000),
    private readonly execFn: GamingBinaryRunner = runBinary
  ) {
    const persisted = this.db.getKvState<string>(KV_PREV_POWER_PLAN);
    if (typeof persisted === 'string' && UUID_RX.test(persisted)) {
      this.previousPowerPlanGuid = persisted;
    }
  }

  private setPreviousPowerPlanGuid(guid: string | null): void {
    this.previousPowerPlanGuid = guid;
    if (guid) {
      this.db.setKvState(KV_PREV_POWER_PLAN, guid);
    } else {
      this.db.deleteKvState(KV_PREV_POWER_PLAN);
    }
  }

  async getStatus(): Promise<GamingStatusReport> {
    const [gm, dvr, hags, raw] = await Promise.all([
      this.registryReader.read('HKCU', 'SOFTWARE\\Microsoft\\GameBar', 'AutoGameModeEnabled'),
      this.registryReader.read('HKCU', 'System\\GameConfigStore', 'GameDVR_Enabled'),
      this.registryReader.read('HKLM', 'SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', 'HwSchMode'),
      this.fetcher().catch(
        (): RawGamesDetectPayload => ({ games: [], gpuPrefs: {}, powerPlans: [] })
      )
    ]);

    const profiles = new Map(this.db.listGameProfiles().map((p) => [p.gameId, p]));
    const gpuPrefs = raw.gpuPrefs ?? {};

    const gpuPrefEntries = Object.entries(gpuPrefs);

    const games: DetectedGame[] = (raw.games ?? [])
      .map((g) => {
        const prof = profiles.get(g.id) ?? null;
        let exe = prof?.executablePath ?? g.executablePath;
        if (!exe && g.installDir) {
          const prefix = `${g.installDir.toLowerCase()}\\`;
          const matched = gpuPrefEntries.find(([k]) => k.startsWith(prefix) && k.endsWith('.exe'));
          if (matched) exe = matched[0];
        }
        const regPref = exe ? parseGpuPrefString(gpuPrefs[exe.toLowerCase()]) : 'default';
        return {
          id: g.id,
          name: g.name,
          platform: g.platform,
          installDir: g.installDir,
          executablePath: exe,
          gpuPreference: prof ? prof.gpuPreference : regPref,
          profile: prof
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

    const platformsScanned = ALL_PLATFORMS.map((platform) => ({
      platform,
      count: games.filter((g) => g.platform === platform).length
    }));

    const powerPlans = raw.powerPlans ?? [];
    const activePlan = powerPlans.find((p) => p.active);

    return {
      checkedAt: Date.now(),
      gameModeEnabled: gm.exists ? gm.value === 1 : true, // padrão Windows 11 = ativo
      gameDvrEnabled: dvr.exists ? dvr.value === 1 : null,
      hagsEnabled: hags.exists ? hags.value === 2 : null,
      powerPlans,
      activePowerPlanGuid: activePlan?.guid ?? null,
      previousPowerPlanGuid: this.previousPowerPlanGuid,
      games,
      platformsScanned
    };
  }

  async setPowerPlan(guid: string): Promise<{ ok: boolean; activeGuid: string; previousGuid: string | null }> {
    if (!UUID_RX.test(guid)) {
      throw new Error('GUID de plano de energia inválido.');
    }
    const status = await this.getStatus();
    const currentGuid = status.activePowerPlanGuid;
    if (currentGuid && currentGuid.toLowerCase() !== guid.toLowerCase() && !this.previousPowerPlanGuid) {
      this.setPreviousPowerPlanGuid(currentGuid);
    }

    const res = await this.execFn('powercfg', ['/setactive', guid], { timeoutMs: 8000, encoding: 'oem' });
    if (res.exitCode !== 0) {
      throw new Error(sanitizeConsoleOutput(res.stderr) || `powercfg retornou código ${res.exitCode}.`);
    }
    this.logger?.info('gaming', `Plano de energia alterado para ${guid}`);
    return { ok: true, activeGuid: guid.toLowerCase(), previousGuid: this.previousPowerPlanGuid };
  }

  async restorePreviousPowerPlan(): Promise<{ ok: boolean; restoredGuid: string }> {
    if (!this.previousPowerPlanGuid) {
      throw new Error('Nenhum plano de energia anterior registrado.');
    }
    const target = this.previousPowerPlanGuid;
    const res = await this.execFn('powercfg', ['/setactive', target], { timeoutMs: 8000, encoding: 'oem' });
    if (res.exitCode !== 0) {
      throw new Error(sanitizeConsoleOutput(res.stderr) || `Falha ao restaurar plano de energia (código ${res.exitCode}).`);
    }
    this.setPreviousPowerPlanGuid(null);
    this.logger?.info('gaming', `Plano de energia anterior restaurado (${target})`);
    return { ok: true, restoredGuid: target };
  }

  async saveGameProfile(input: GameProfileInput): Promise<GameProfile> {
    const profile: GameProfile = {
      gameId: input.gameId,
      gameName: input.gameName.trim(),
      platform: input.platform,
      executablePath: input.executablePath ? input.executablePath.trim() : null,
      gpuPreference: input.gpuPreference,
      preferredPowerPlanGuid: input.preferredPowerPlanGuid ?? null,
      notes: input.notes ? input.notes.trim() : null,
      updatedAt: Date.now()
    };

    // Aplica preferência oficial de GPU do Windows quando houver caminho .exe válido,
    // preservando outras opções do Windows e salvando o valor anterior para restauração.
    if (profile.executablePath && /^[A-Za-z]:\\[^<>:"|?*\x00-\x1F]+\.exe$/i.test(profile.executablePath)) {
      const current = await this.registryReader.read('HKCU', GPU_PREF_KEY, profile.executablePath);
      if (current.error) {
        throw new Error(current.error);
      }
      const currentRaw = current.exists && typeof current.value === 'string' ? current.value : null;

      // Salva o valor anterior apenas na primeira gravação (ou se o executável mudou)
      const prevKey = kvPrevGpuPrefKey(profile.gameId);
      const existingPrev = this.db.getKvState<SavedGpuPrefState>(prevKey);
      if (!existingPrev || existingPrev.executablePath.toLowerCase() !== profile.executablePath.toLowerCase()) {
        this.db.setKvState(prevKey, {
          executablePath: profile.executablePath,
          existed: current.exists,
          rawValue: currentRaw
        } satisfies SavedGpuPrefState);
      }

      const merged = mergeGpuPreferenceValue(currentRaw, profile.gpuPreference);
      const regRes =
        merged === null
          ? await this.registryWriter.deleteValue('HKCU', GPU_PREF_KEY, profile.executablePath)
          : await this.registryWriter.write('HKCU', GPU_PREF_KEY, profile.executablePath, 'REG_SZ', merged);
      if (!regRes.ok) {
        throw new Error(regRes.error || 'Falha ao atualizar preferência oficial de GPU no Registro.');
      }
    }

    this.db.upsertGameProfile(profile);
    this.logger?.info('gaming', `Perfil salvo para ${profile.gameName} (${profile.gpuPreference})`);
    return profile;
  }

  async deleteGameProfile(
    gameId: string,
    restoreGpuPreference = true
  ): Promise<{ deleted: boolean; gpuRestored: boolean }> {
    const prevKey = kvPrevGpuPrefKey(gameId);
    const savedPrev = this.db.getKvState<SavedGpuPrefState>(prevKey);
    const deleted = this.db.deleteGameProfile(gameId);

    let gpuRestored = false;
    if (restoreGpuPreference && savedPrev) {
      const regRes =
        savedPrev.existed && savedPrev.rawValue !== null
          ? await this.registryWriter.write(
              'HKCU',
              GPU_PREF_KEY,
              savedPrev.executablePath,
              'REG_SZ',
              savedPrev.rawValue
            )
          : await this.registryWriter.deleteValue('HKCU', GPU_PREF_KEY, savedPrev.executablePath);
      if (regRes.ok) {
        gpuRestored = true;
        this.db.deleteKvState(prevKey);
      } else {
        this.logger?.warn('gaming', `Não foi possível restaurar preferência de GPU anterior para ${gameId}`, {
          error: regRes.error
        });
      }
    } else if (!restoreGpuPreference && savedPrev) {
      this.db.deleteKvState(prevKey);
    }

    return { deleted, gpuRestored };
  }
}

export function parseGpuPrefString(raw?: string): GpuPreferenceMode {
  if (!raw) return 'default';
  if (/GpuPreference=2/i.test(raw)) return 'high-performance';
  if (/GpuPreference=1/i.test(raw)) return 'power-saving';
  return 'default';
}
