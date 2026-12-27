import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { runBinary, type AllowedBinary, type ExecOptions, type ExecResult } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
import type { RegistryReader } from '@core/optimization-engine/registry-reader';
import type { RegistryWriter } from '@core/optimization-engine/registry-writer';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import { OriginalValueStore, originalNotSaved } from '@core/storage/original-value';
import type {
  DetectedGame,
  GamePlatform,
  GameProfile,
  GameProfileInput,
  GameProfileRemovalResult,
  GamesDetectionState,
  GamingStatusReport,
  GpuPreferenceMode,
  PowerPlanOption
} from '@shared/types/gaming';
export { analyzeBottleneck } from '@shared/lib/bottleneck';

const UUID_RX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const GPU_PREF_KEY = 'Software\\Microsoft\\DirectX\\UserGpuPreferences';
const ALL_PLATFORMS: readonly GamePlatform[] = ['steam', 'epic', 'xbox', 'gog', 'ea', 'ubisoft', 'battlenet'];
const KV_PREV_POWER_PLAN = 'gaming.previous_power_plan_guid';
const isPlanGuid = (value: unknown): value is string => typeof value === 'string' && UUID_RX.test(value);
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

function isSavedGpuPref(value: unknown): value is SavedGpuPrefState {
  const v = value as Partial<SavedGpuPrefState> | null;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v.executablePath === 'string' &&
    typeof v.existed === 'boolean' &&
    (v.rawValue === null || typeof v.rawValue === 'string')
  );
}

const EXE_PATH_RX = /^[A-Za-z]:\\[^<>:"|?*\x00-\x1F]+\.exe$/i;
const sameExe = (a: string | null, b: string | null) => a !== null && b !== null && a.toLowerCase() === b.toLowerCase();
const reasonOf = (err: unknown) => (err instanceof Error ? err.message : String(err)).trim().replace(/\.?$/, '.');

export interface RawGamesDetectPayload {
  /** Seções do script que falharam; ausente = nenhuma falha informada. */
  failedSections?: string[];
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

/** Extrai só o GUID de `powercfg /getactivescheme`, pois o rótulo e o nome do plano são traduzidos. */
export function parseActivePowerPlanGuid(stdout: string): string | null {
  const match = /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/i.exec(stdout);
  return match ? match[0].toLowerCase() : null;
}

export class GamingService {
  private readonly originalPlan: OriginalValueStore<string>;
  private readonly originalGpu: OriginalValueStore<SavedGpuPrefState>;

  constructor(
    private readonly db: CoreDatabase,
    private readonly registryReader: RegistryReader,
    private readonly registryWriter: RegistryWriter,
    private readonly logger?: AppLogger,
    private readonly fetcher: () => Promise<RawGamesDetectPayload> = () =>
      runScriptJson<RawGamesDetectPayload>('games-detect', {}, 25000),
    private readonly execFn: GamingBinaryRunner = runBinary
  ) {
    this.originalPlan = new OriginalValueStore(db, 'o plano de energia anterior', isPlanGuid);
    this.originalGpu = new OriginalValueStore(db, 'a preferência de GPU original', isSavedGpuPref);
  }

  /** Plano anterior para exibição: falha de leitura aparece como ausência, sem prometer restauração. */
  private savedPowerPlanGuid(): string | null {
    const saved = this.db.getKvState(KV_PREV_POWER_PLAN);
    return isPlanGuid(saved) ? saved : null;
  }

  private async queryActivePowerPlan(): Promise<string | null> {
    try {
      const res = await this.execFn('powercfg', ['/getactivescheme'], { timeoutMs: 8000, encoding: 'oem' });
      return res.exitCode === 0 ? parseActivePowerPlanGuid(res.stdout) : null;
    } catch {
      return null;
    }
  }

  private discardSavedPowerPlan(): void {
    if (!this.originalPlan.discard(KV_PREV_POWER_PLAN)) {
      this.logger?.warn('gaming', 'Não foi possível limpar o plano de energia anterior salvo');
    }
  }

  async getStatus(): Promise<GamingStatusReport> {
    const [gm, dvr, hags, detected] = await Promise.all([
      this.registryReader.read('HKCU', 'SOFTWARE\\Microsoft\\GameBar', 'AutoGameModeEnabled'),
      this.registryReader.read('HKCU', 'System\\GameConfigStore', 'GameDVR_Enabled'),
      this.registryReader.read('HKLM', 'SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', 'HwSchMode'),
      this.fetcher().catch((err: unknown): RawGamesDetectPayload | null => {
        this.logger?.warn('gaming', 'A detecção de jogos falhou', { error: reasonOf(err) });
        return null;
      })
    ]);
    const raw: RawGamesDetectPayload = detected ?? { games: [], gpuPrefs: {}, powerPlans: [] };
    const failedSections = raw.failedSections ?? [];
    const detection: GamesDetectionState = {
      status: detected === null ? 'failed' : failedSections.length > 0 ? 'partial' : 'ok',
      failedSections
    };

    const profiles = new Map(this.db.listGameProfiles().map((p) => [p.gameId, p]));
    const gpuPrefs = raw.gpuPrefs ?? {};

    const gpuPrefEntries = Object.entries(gpuPrefs);

    // Sem a detecção, os perfis salvos continuam visíveis e editáveis
    const detectedIds = new Set((raw.games ?? []).map((g) => g.id));
    const savedOnly: DetectedGame[] = [...profiles.values()]
      .filter((p) => !detectedIds.has(p.gameId) && (detected === null || failedSections.includes(p.platform)))
      .map((p) => ({
        id: p.gameId,
        name: p.gameName,
        platform: p.platform,
        installDir: null,
        executablePath: p.executablePath,
        gpuPreference: p.gpuPreference,
        profile: p
      }));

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
      .concat(savedOnly)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

    const platformsScanned = ALL_PLATFORMS.map((platform) => ({
      platform,
      count: games.filter((g) => g.platform === platform).length
    }));

    const powerPlans = raw.powerPlans ?? [];
    const activePlan = powerPlans.find((p) => p.active);

    return {
      detection,
      checkedAt: Date.now(),
      gameModeEnabled: gm.exists ? gm.value === 1 : true, // padrão Windows 11 = ativo
      gameDvrEnabled: dvr.exists ? dvr.value === 1 : null,
      hagsEnabled: hags.exists ? hags.value === 2 : null,
      powerPlans,
      activePowerPlanGuid: activePlan?.guid ?? null,
      previousPowerPlanGuid: this.savedPowerPlanGuid(),
      games,
      platformsScanned
    };
  }

  async setPowerPlan(guid: string): Promise<{ ok: boolean; activeGuid: string; previousGuid: string | null }> {
    if (!UUID_RX.test(guid)) {
      throw new Error('GUID de plano de energia inválido.');
    }
    // Ler → salvar → confirmar → alterar, sem depender da varredura de jogos
    const currentGuid = await this.queryActivePowerPlan();
    if (!currentGuid) {
      throw originalNotSaved('Não foi possível identificar o plano de energia ativo.');
    }
    if (currentGuid === guid.toLowerCase()) {
      return { ok: true, activeGuid: currentGuid, previousGuid: this.savedPowerPlanGuid() };
    }
    const { created, original } = this.originalPlan.saveIfAbsent(KV_PREV_POWER_PLAN, currentGuid);

    let res: ExecResult;
    try {
      res = await this.execFn('powercfg', ['/setactive', guid], { timeoutMs: 8000, encoding: 'oem' });
    } catch (err) {
      // Sem resposta, a troca pode ter ocorrido: só descarta o anterior se o plano continuar igual
      if (created && (await this.queryActivePowerPlan()) === currentGuid) this.discardSavedPowerPlan();
      throw err;
    }
    if (res.exitCode !== 0) {
      if (created) this.discardSavedPowerPlan();
      throw new Error(sanitizeConsoleOutput(res.stderr) || `powercfg retornou código ${res.exitCode}.`);
    }
    this.logger?.info('gaming', `Plano de energia alterado para ${guid}`);
    return { ok: true, activeGuid: guid.toLowerCase(), previousGuid: original };
  }

  async restorePreviousPowerPlan(): Promise<{ ok: boolean; restoredGuid: string }> {
    const target = this.originalPlan.read(KV_PREV_POWER_PLAN);
    if (!target) {
      throw new Error('Nenhum plano de energia anterior registrado.');
    }
    const res = await this.execFn('powercfg', ['/setactive', target], { timeoutMs: 8000, encoding: 'oem' });
    if (res.exitCode !== 0) {
      throw new Error(sanitizeConsoleOutput(res.stderr) || `Falha ao restaurar plano de energia (código ${res.exitCode}).`);
    }
    if ((await this.queryActivePowerPlan()) !== target.toLowerCase()) {
      throw new Error('A restauração do plano de energia não foi confirmada pelo Windows. O plano anterior continua salvo.');
    }
    this.discardSavedPowerPlan();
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

    // Só um caminho .exe válido recebe a preferência oficial de GPU do Windows
    const exe = profile.executablePath && EXE_PATH_RX.test(profile.executablePath) ? profile.executablePath : null;
    const key = kvPrevGpuPrefKey(profile.gameId);
    const saved = this.originalGpu.read(key);
    const leavesOldExe = saved !== null && !sameExe(saved.executablePath, exe);
    const change = new GpuChange(this);

    try {
      const before = exe ? await this.readGpuValue(exe) : null;
      if (leavesOldExe) await this.releaseExecutable(profile.gameId, saved, change);

      if (exe) {
        if (!saved || leavesOldExe) {
          const original = this.oldestOriginal(profile.gameId, exe, null) ?? {
            executablePath: exe,
            existed: before !== null,
            rawValue: before
          };
          change.onUndo(() => {
            if (saved) this.originalGpu.replace(key, saved);
            else if (!this.originalGpu.discard(key)) throw new Error('original não descartado');
          });
          this.originalGpu.replace(key, original);
        }
        await change.apply(exe, before, mergeGpuPreferenceValue(before, profile.gpuPreference));
      }
      this.db.upsertGameProfile(profile);
    } catch (err) {
      throw await change.rollback(err, 'O perfil não foi salvo.');
    }

    if (leavesOldExe && !exe) this.discardGpuOriginal(profile.gameId);
    this.logger?.info('gaming', `Perfil salvo para ${profile.gameName} (${profile.gpuPreference})`);
    return profile;
  }

  async deleteGameProfile(gameId: string, restoreGpuPreference = true): Promise<GameProfileRemovalResult> {
    const saved = this.originalGpu.read(kvPrevGpuPrefKey(gameId));
    const change = new GpuChange(this);
    let gpuState: GameProfileRemovalResult['gpuState'] = 'none';
    let deleted: boolean;
    try {
      // Restaura primeiro e só então apaga o perfil, para que uma falha permita nova tentativa
      if (saved && restoreGpuPreference) gpuState = await this.releaseExecutable(gameId, saved, change);
      deleted = this.db.deleteGameProfile(gameId);
    } catch (err) {
      throw await change.rollback(err, 'O perfil não foi removido.');
    }
    if (saved) this.discardGpuOriginal(gameId);
    return { deleted, gpuRestored: gpuState === 'restored', gpuState };
  }

  private discardGpuOriginal(gameId: string): void {
    if (!this.originalGpu.discard(kvPrevGpuPrefKey(gameId))) {
      this.logger?.warn('gaming', `Não foi possível limpar a preferência de GPU original salva de ${gameId}`);
    }
  }

  private otherProfilesUsing(gameId: string, exe: string): GameProfile[] {
    return this.db.listGameProfiles().filter((p) => p.gameId !== gameId && sameExe(p.executablePath, exe));
  }

  /**
   * Original real de um executável: o mais antigo entre os perfis que o usam.
   * Os mais novos podem conter um valor gravado pelo próprio app (bancos até a 3.0.2).
   */
  private oldestOriginal(gameId: string, exe: string, own: string | null): SavedGpuPrefState | null {
    const keys = this.otherProfilesUsing(gameId, exe).map((p) => kvPrevGpuPrefKey(p.gameId));
    if (own) keys.push(own);
    const entries = keys
      .map((k) => this.originalGpu.readEntry(k))
      .filter((e): e is NonNullable<typeof e> => e !== null && sameExe(e.value.executablePath, exe))
      .sort((a, b) => a.savedAt - b.savedAt);
    return entries[0]?.value ?? null;
  }

  /**
   * Desfaz a preferência que o perfil aplicou ao executável. Se outro perfil ainda o usa,
   * mantém a preferência desse perfil e repassa a ele o original real.
   */
  private async releaseExecutable(
    gameId: string,
    saved: SavedGpuPrefState,
    change: GpuChange
  ): Promise<'restored' | 'shared'> {
    const exe = saved.executablePath;
    const before = await this.readGpuValue(exe);
    const others = this.otherProfilesUsing(gameId, exe);
    const original = this.oldestOriginal(gameId, exe, kvPrevGpuPrefKey(gameId)) ?? saved;
    if (others.length === 0) {
      await change.apply(exe, before, original.existed ? original.rawValue : null);
      return 'restored';
    }
    for (const other of others) {
      const otherKey = kvPrevGpuPrefKey(other.gameId);
      if (JSON.stringify(this.originalGpu.read(otherKey)) !== JSON.stringify(original)) {
        this.originalGpu.replace(otherKey, original);
      }
    }
    // listGameProfiles ordena do mais recente para o mais antigo
    await change.apply(exe, before, mergeGpuPreferenceValue(before, others[0]!.gpuPreference));
    return 'shared';
  }

  private async readGpuValue(exe: string): Promise<string | null> {
    const current = await this.registryReader.read('HKCU', GPU_PREF_KEY, exe);
    if (current.error) throw new Error(`Não foi possível ler a preferência de GPU atual: ${current.error}`);
    if (!current.exists) return null;
    if (typeof current.value !== 'string') {
      throw new Error('A preferência de GPU atual está em um formato não reconhecido.');
    }
    return current.value;
  }

  /** @internal Usado por `GpuChange`: deixa o valor como pedido, sem gravar o que já está certo. */
  async ensureGpuValue(exe: string, target: string | null, known?: string | null): Promise<void> {
    const current = known === undefined ? await this.readGpuValue(exe) : known;
    if (current === target) return;
    const res =
      target === null
        ? await this.registryWriter.deleteValue('HKCU', GPU_PREF_KEY, exe)
        : await this.registryWriter.write('HKCU', GPU_PREF_KEY, exe, 'REG_SZ', target);
    if (!res.ok) throw new Error(res.error || 'Falha ao atualizar preferência oficial de GPU no Registro.');
  }
}

/** Acumula os passos de uma operação para desfazê-los, na ordem inversa, se um deles falhar. */
class GpuChange {
  private readonly undo: Array<() => void | Promise<void>> = [];
  private touchedRegistry = false;

  constructor(private readonly gaming: GamingService) {}

  onUndo(step: () => void | Promise<void>): void {
    this.undo.push(step);
  }

  async apply(exe: string, before: string | null, target: string | null): Promise<void> {
    this.touchedRegistry = true;
    // Registrado antes da gravação: uma falha sem resposta pode ter alterado o valor
    this.onUndo(() => this.gaming.ensureGpuValue(exe, before));
    await this.gaming.ensureGpuValue(exe, target, before);
  }

  /** Para no primeiro passo que não puder ser desfeito, preservando o original ainda necessário. */
  async rollback(cause: unknown, outcome: string): Promise<Error> {
    let undone = true;
    try {
      for (const step of this.undo.reverse()) await step();
    } catch {
      undone = false;
    }
    if (!this.touchedRegistry && cause instanceof Error && cause.message.startsWith('ORIGINAL_NOT_SAVED')) return cause;
    const reason = reasonOf(cause).replace(/^ORIGINAL_NOT_SAVED:\s*/, '');
    const state = !this.touchedRegistry
      ? 'Nada foi alterado no Registro.'
      : undone
        ? 'Os valores anteriores foram repostos.'
        : 'Não foi possível repor os valores anteriores no Registro; o original continua guardado.';
    return new Error(`GAME_PROFILE_FAILED: ${outcome} ${reason} ${state}`);
  }
}

export function parseGpuPrefString(raw?: string): GpuPreferenceMode {
  if (!raw) return 'default';
  if (/GpuPreference=2/i.test(raw)) return 'high-performance';
  if (/GpuPreference=1/i.test(raw)) return 'power-saving';
  return 'default';
}
