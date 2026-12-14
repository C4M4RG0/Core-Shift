import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { runBinary } from '@core/security/exec';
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

export class GamingService {
  private previousPowerPlanGuid: string | null = null;

  constructor(
    private readonly db: CoreDatabase,
    private readonly registryReader: RegistryReader,
    private readonly registryWriter: RegistryWriter,
    private readonly logger?: AppLogger,
    private readonly fetcher: () => Promise<RawGamesDetectPayload> = () =>
      runScriptJson<RawGamesDetectPayload>('games-detect', {}, 25000)
  ) {}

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
      this.previousPowerPlanGuid = currentGuid;
    }

    const res = await runBinary('powercfg', ['/setactive', guid], { timeoutMs: 8000, encoding: 'oem' });
    if (res.exitCode !== 0) {
      throw new Error(sanitizeConsoleOutput(res.stderr) || `powercfg retornou código ${res.exitCode}.`);
    }
    this.logger?.info('gaming', `Plano de energia alterado para ${guid}`);
    return { ok: true, activeGuid: guid.toLowerCase(), previousGuid: this.previousPowerPlanGuid };
  }

  async restorePreviousPowerPlan(): Promise<{ ok: boolean; restoredGuid: string }> {
    if (!this.previousPowerPlanGuid) {
      throw new Error('Nenhum plano de energia anterior registrado nesta sessão.');
    }
    const target = this.previousPowerPlanGuid;
    const res = await runBinary('powercfg', ['/setactive', target], { timeoutMs: 8000, encoding: 'oem' });
    if (res.exitCode !== 0) {
      throw new Error(sanitizeConsoleOutput(res.stderr) || `Falha ao restaurar plano de energia (código ${res.exitCode}).`);
    }
    this.previousPowerPlanGuid = null;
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

    // Aplica preferência oficial de GPU do Windows quando houver caminho .exe válido
    if (profile.executablePath && /^[A-Za-z]:\\[^<>:"|?*]+\.exe$/i.test(profile.executablePath)) {
      const regRes =
        profile.gpuPreference === 'default'
          ? await this.registryWriter.deleteValue('HKCU', GPU_PREF_KEY, profile.executablePath)
          : await this.registryWriter.write(
              'HKCU',
              GPU_PREF_KEY,
              profile.executablePath,
              'REG_SZ',
              profile.gpuPreference === 'high-performance' ? 'GpuPreference=2;' : 'GpuPreference=1;'
            );
      if (!regRes.ok) {
        throw new Error(regRes.error || 'Falha ao atualizar preferência oficial de GPU no Registro.');
      }
    }

    this.db.upsertGameProfile(profile);
    this.logger?.info('gaming', `Perfil salvo para ${profile.gameName} (${profile.gpuPreference})`);
    return profile;
  }

  deleteGameProfile(gameId: string): boolean {
    return this.db.deleteGameProfile(gameId);
  }
}

export function parseGpuPrefString(raw?: string): GpuPreferenceMode {
  if (!raw) return 'default';
  if (/GpuPreference=2/i.test(raw)) return 'high-performance';
  if (/GpuPreference=1/i.test(raw)) return 'power-saving';
  return 'default';
}
