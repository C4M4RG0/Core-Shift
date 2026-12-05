import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEEP_CLEAN_APPS_DEV_RULES } from '@core/deep-clean/catalog-apps-dev';
import { DeepCleanSessionController } from '@core/deep-clean/session-controller';
import {
  diagnoseOrphanStartupEntries,
  extractExecutableFromCommand
} from '@core/deep-clean/leftovers-diagnostics';
import type { StartupEntry } from '@shared/types/management';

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

describe('Deep Clean — Rodada 4.4 (Aplicativos, Desenvolvimento e Diagnóstico de Resíduos)', () => {
  it('cobre os 12 aplicativos e 9 caches de dev (com dev fora do modo seguro automático)', () => {
    const ids = DEEP_CLEAN_APPS_DEV_RULES.map((r) => r.id);
    for (const app of [
      'discord',
      'spotify',
      'teams',
      'zoom',
      'adobe',
      'obs',
      'davinci',
      'visualstudio',
      'vscode',
      'office',
      'telegram',
      'whatsapp'
    ]) {
      expect(ids.some((id) => id.startsWith(`apps.${app}.`))).toBe(true);
    }

    for (const dev of ['npm', 'yarn', 'pnpm', 'pip', 'cargo', 'nuget', 'gradle', 'maven', 'jetbrains']) {
      const rule = DEEP_CLEAN_APPS_DEV_RULES.find((r) => r.id.startsWith(`dev.${dev}.`));
      expect(rule).toBeDefined();
      // Caches de dev nunca devem ser risk: 'safe' (ficam fora da limpeza rápida automática)
      expect(rule?.risk).not.toBe('safe');
    }
  });

  it('detecta caches de apps e dev preservando User/settings.json, cenas OBS, Local Storage e projetos', async () => {
    const appData = makeTempDir('coreshift-ad-roam-');
    const localAppData = makeTempDir('coreshift-ad-local-');
    const userProfile = makeTempDir('coreshift-ad-user-');
    const oldTime = new Date(Date.now() - 48 * 3600 * 1000);

    // Discord
    writeRel(appData, 'discord\\Cache\\Cache_Data\\d1.bin', 'aaaaaaaaaa');
    writeRel(appData, 'discord\\Local Storage\\leveldb\\token.ldb', 'protegido');

    // VS Code
    writeRel(appData, 'Code\\Cache\\Cache_Data\\vsc1.bin', 'bbbbbbbbbb');
    writeRel(appData, 'Code\\User\\settings.json', 'protegido');

    // OBS Studio
    const obsLog = writeRel(appData, 'obs-studio\\logs\\2026-11-01.txt', 'cccccccccc');
    fs.utimesSync(obsLog, oldTime, oldTime);
    writeRel(appData, 'obs-studio\\basic\\scenes\\MinhaCena.json', 'protegido');

    // npm cache (>24h)
    const npmFile = writeRel(localAppData, 'npm-cache\\_cacache\\pkg.tgz', 'dddddddddd');
    fs.utimesSync(npmFile, oldTime, oldTime);

    // Cargo cache (>24h)
    const cargoFile = writeRel(userProfile, '.cargo\\registry\\cache\\crate.crate', 'eeeeeeeeee');
    fs.utimesSync(cargoFile, oldTime, oldTime);

    const ctrl = new DeepCleanSessionController(undefined, DEEP_CLEAN_APPS_DEV_RULES, () => ({
      APPDATA: appData,
      LOCALAPPDATA: localAppData,
      USERPROFILE: userProfile
    }));

    const session = await ctrl.runScanToCompletion({ mode: 'deep' });
    expect(session.status).toBe('completed');
    expect(session.matchedCandidates).toBe(5);

    const page = ctrl.getPage({ sessionId: session.sessionId, limit: 50 });
    const names = page.items.map((i) => i.fileName);

    expect(names).not.toContain('token.ldb');
    expect(names).not.toContain('settings.json');
    expect(names).not.toContain('MinhaCena.json');
    expect(names.sort()).toEqual(['2026-11-01.txt', 'crate.crate', 'd1.bin', 'pkg.tgz', 'vsc1.bin']);
  });

  it('diagnostica entradas de inicialização órfãs em modo somente diagnóstico preservando válidas e protegidas', async () => {
    expect(extractExecutableFromCommand('"C:\\Apps\\OldTool\\tool.exe" --minimized')).toBe(
      'C:\\Apps\\OldTool\\tool.exe'
    );

    const entries: StartupEntry[] = [
      {
        id: 'hkcu-run:OldApp',
        name: 'OldApp',
        command: '"C:\\Apps\\Uninstalled\\oldapp.exe" --silent',
        origin: 'hkcu-run',
        location: 'HKCU\\...\\Run',
        enabled: true,
        requiresAdmin: false,
        protected: false,
        protectedReason: null
      },
      {
        id: 'hkcu-run:ValidApp',
        name: 'ValidApp',
        command: 'C:\\Apps\\Valid\\app.exe',
        origin: 'hkcu-run',
        location: 'HKCU\\...\\Run',
        enabled: true,
        requiresAdmin: false,
        protected: false,
        protectedReason: null
      },
      {
        id: 'hkcu-run:CoreShift',
        name: 'CoreShift',
        command: 'C:\\Apps\\Missing\\coreshift.exe',
        origin: 'hkcu-run',
        location: 'HKCU\\...\\Run',
        enabled: true,
        requiresAdmin: false,
        protected: true,
        protectedReason: 'Protegido'
      }
    ];

    const findings = await diagnoseOrphanStartupEntries(entries, async (p) => p.includes('Valid'));
    expect(findings).toHaveLength(1);
    expect(findings[0]?.name).toBe('OldApp');
    expect(findings[0]?.actionPolicy).toBe('diagnostic-only');
  });
});
