import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEEP_CLEAN_GPU_GAMES_RULES } from '@core/deep-clean/catalog-gpu-games';
import { DeepCleanSessionController } from '@core/deep-clean/session-controller';

const tmpDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function writeRel(base: string, rel: string, content = '1234567890'): string {
  const full = path.join(base, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Deep Clean — Rodada 4.3 (GPU, Shaders e Jogos)', () => {
  it('cobre DirectX, NVIDIA, AMD, Intel (com aviso de reconstrução) e todos os 9 launchers previstos', () => {
    const ids = DEEP_CLEAN_GPU_GAMES_RULES.map((r) => r.id);
    for (const gpuId of [
      'gpu.directx.shader-cache',
      'gpu.nvidia.shader-cache',
      'gpu.nvidia.installer-cache',
      'gpu.amd.shader-cache',
      'gpu.intel.shader-cache'
    ]) {
      expect(ids).toContain(gpuId);
    }

    for (const shaderId of [
      'gpu.directx.shader-cache',
      'gpu.nvidia.shader-cache',
      'gpu.amd.shader-cache',
      'gpu.intel.shader-cache'
    ]) {
      const rule = DEEP_CLEAN_GPU_GAMES_RULES.find((r) => r.id === shaderId);
      expect(rule?.sideEffects.toLowerCase()).toMatch(/recompil|shader/);
    }

    for (const launcher of ['steam', 'epic', 'ubisoft', 'ea', 'battlenet', 'riot', 'xbox', 'gog', 'rockstar']) {
      expect(ids.some((id) => id.startsWith(`games.${launcher}.`))).toBe(true);
    }
  });

  it('detecta caches de shaders e launchers preservando 100% de saves, mods, configs, capturas e autenticação', async () => {
    const localAppData = makeTempDir('coreshift-gg-local-');
    const localLow = makeTempDir('coreshift-gg-low-');
    const programData = makeTempDir('coreshift-gg-prog-');

    // GPU shaders (esperados)
    writeRel(localAppData, 'D3DSCache\\shader1.bin', 'aaaaaaaaaa');
    writeRel(localAppData, 'NVIDIA\\DXCache\\nv1.bin', 'bbbbbbbbbb');
    writeRel(localAppData, 'AMD\\DxCache\\amd1.bin', 'cccccccccc');
    writeRel(localLow, 'Intel\\ShaderCache\\intel1.bin', 'dddddddddd');

    // Launchers (caches esperados + arquivos protegidos que NUNCA podem entrar)
    writeRel(localAppData, 'Steam\\htmlcache\\Cache\\s1.dat', 'eeeeeeeeee');
    writeRel(localAppData, 'Steam\\htmlcache\\userdata\\save1.sav', 'protegido');

    writeRel(localAppData, 'EpicGamesLauncher\\Saved\\webcache_4430\\e1.dat', 'ffffffffff');
    writeRel(localAppData, 'EpicGamesLauncher\\Saved\\Config\\GameUserSettings.ini', 'protegido');

    writeRel(localAppData, 'Ubisoft Game Launcher\\cache\\u1.dat', 'gggggggggg');
    writeRel(localAppData, 'Ubisoft Game Launcher\\savegames\\123\\save.ubi', 'protegido');
    writeRel(localAppData, 'Ubisoft Game Launcher\\settings.yaml', 'protegido');

    writeRel(localAppData, 'Riot Games\\Riot Client\\Logs\\riot.log', 'hhhhhhhhhh');
    writeRel(localAppData, 'Riot Games\\Riot Client\\Config\\RiotGamesPrivateSettings.yaml', 'protegido');

    writeRel(localAppData, 'Packages\\Microsoft.GamingApp_8wekyb3d8bbwe\\LocalCache\\x1.dat', 'iiiiiiiiii');
    writeRel(localAppData, 'Packages\\Microsoft.GamingApp_8wekyb3d8bbwe\\LocalState\\auth.db', 'protegido');

    writeRel(programData, 'GOG.com\\Galaxy\\webcache\\g1.dat', 'jjjjjjjjjj');
    writeRel(programData, 'GOG.com\\Galaxy\\storage\\galaxy-2.0.db', 'protegido');

    const ctrl = new DeepCleanSessionController(undefined, DEEP_CLEAN_GPU_GAMES_RULES, () => ({
      LOCALAPPDATA: localAppData,
      LOCALLOW: localLow,
      ProgramData: programData
    }));

    const session = await ctrl.runScanToCompletion({ mode: 'deep' });
    expect(session.status).toBe('completed');
    expect(session.matchedCandidates).toBe(10);
    expect(session.totalEstimatedReclaimableBytes).toBe(100);

    const page = ctrl.getPage({ sessionId: session.sessionId, limit: 50 });
    const names = page.items.map((i) => i.fileName);

    for (const protectedFile of [
      'save1.sav',
      'GameUserSettings.ini',
      'save.ubi',
      'settings.yaml',
      'RiotGamesPrivateSettings.yaml',
      'auth.db',
      'galaxy-2.0.db'
    ]) {
      expect(names).not.toContain(protectedFile);
    }

    expect(names.sort()).toEqual([
      'amd1.bin',
      'e1.dat',
      'g1.dat',
      'intel1.bin',
      'nv1.bin',
      'riot.log',
      's1.dat',
      'shader1.bin',
      'u1.dat',
      'x1.dat'
    ]);
  });
});
