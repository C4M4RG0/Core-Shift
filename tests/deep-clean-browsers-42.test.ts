import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEEP_CLEAN_BROWSER_RULES } from '@core/deep-clean/catalog-browsers';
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

describe('Deep Clean — Rodada 4.2 (Navegadores: detecção multi-perfil e proteção estrita)', () => {
  it('cobre todos os 7 navegadores previstos (Chrome, Edge, Firefox, Brave, Opera, Opera GX e Vivaldi)', () => {
    const ids = DEEP_CLEAN_BROWSER_RULES.map((r) => r.id);
    for (const slug of ['chrome', 'edge', 'firefox', 'brave', 'opera', 'opera-gx', 'vivaldi']) {
      expect(ids).toContain(`browser.${slug}.caches`);
      expect(ids).toContain(`browser.${slug}.crashes`);
    }
    expect(DEEP_CLEAN_BROWSER_RULES.every((r) => r.category === 'browsers' && r.risk === 'safe')).toBe(true);
  });

  it('detecta caches multi-perfil em Chromium/Opera GX/Firefox e preserva 100% de senhas, cookies, sessões e histórico', async () => {
    const localAppData = makeTempDir('coreshift-b42-local-');
    const appData = makeTempDir('coreshift-b42-roam-');
    const oldTime = new Date(Date.now() - 48 * 3600 * 1000);

    // Chrome multi-perfil (Default + Profile 1)
    writeRel(localAppData, 'Google\\Chrome\\User Data\\Default\\Cache\\Cache_Data\\f_0001', 'aaaaaaaaaa');
    writeRel(localAppData, 'Google\\Chrome\\User Data\\Profile 1\\GPUCache\\data_0', 'bbbbbbbbbb');
    writeRel(localAppData, 'Google\\Chrome\\User Data\\Profile 1\\Code Cache\\js\\abc', 'cccccccccc');
    const chromeCrash = writeRel(localAppData, 'Google\\Chrome\\User Data\\Crashpad\\reports\\old.dmp', 'dddddddddd');
    fs.utimesSync(chromeCrash, oldTime, oldTime);

    // Arquivos sensíveis do Chrome que NUNCA podem entrar nos candidatos
    writeRel(localAppData, 'Google\\Chrome\\User Data\\Local State', 'secret');
    writeRel(localAppData, 'Google\\Chrome\\User Data\\Default\\Login Data', 'secret');
    writeRel(localAppData, 'Google\\Chrome\\User Data\\Default\\Network\\Cookies', 'secret');
    writeRel(localAppData, 'Google\\Chrome\\User Data\\Default\\Web Data', 'secret');
    writeRel(localAppData, 'Google\\Chrome\\User Data\\Default\\Bookmarks', 'secret');
    writeRel(localAppData, 'Google\\Chrome\\User Data\\Default\\History', 'secret');
    writeRel(localAppData, 'Google\\Chrome\\User Data\\Default\\Preferences', 'secret');
    writeRel(localAppData, 'Google\\Chrome\\User Data\\Default\\Sessions\\Session_1', 'secret');

    // Opera GX
    writeRel(localAppData, 'Opera Software\\Opera GX Stable\\Cache\\Cache_Data\\gx_cache', 'eeeeeeeeee');
    writeRel(localAppData, 'Opera Software\\Opera GX Stable\\Login Data', 'secret');
    writeRel(localAppData, 'Opera Software\\Opera GX Stable\\Cookies', 'secret');

    // Firefox multi-perfil
    writeRel(localAppData, 'Mozilla\\Firefox\\Profiles\\abc.default-release\\cache2\\entries\\entry1', 'ffffffffff');
    writeRel(localAppData, 'Mozilla\\Firefox\\Profiles\\xyz.dev\\startupCache\\sc.bin', 'gggggggggg');
    const ffCrash = writeRel(appData, 'Mozilla\\Firefox\\Crash Reports\\pending\\c1.dmp', 'hhhhhhhhhh');
    fs.utimesSync(ffCrash, oldTime, oldTime);

    // Arquivos sensíveis do Firefox que NUNCA podem entrar nos candidatos
    writeRel(localAppData, 'Mozilla\\Firefox\\Profiles\\abc.default-release\\logins.json', 'secret');
    writeRel(localAppData, 'Mozilla\\Firefox\\Profiles\\abc.default-release\\key4.db', 'secret');
    writeRel(localAppData, 'Mozilla\\Firefox\\Profiles\\abc.default-release\\cookies.sqlite', 'secret');
    writeRel(localAppData, 'Mozilla\\Firefox\\Profiles\\abc.default-release\\places.sqlite', 'secret');
    writeRel(localAppData, 'Mozilla\\Firefox\\Profiles\\abc.default-release\\sessionstore.jsonlz4', 'secret');

    const ctrl = new DeepCleanSessionController(undefined, DEEP_CLEAN_BROWSER_RULES, () => ({
      LOCALAPPDATA: localAppData,
      APPDATA: appData
    }));

    const session = await ctrl.runScanToCompletion({ mode: 'deep' });
    expect(session.status).toBe('completed');
    expect(session.matchedCandidates).toBe(8);
    expect(session.totalEstimatedReclaimableBytes).toBe(80);

    const page = ctrl.getPage({ sessionId: session.sessionId, limit: 50 });
    const matchedNames = page.items.map((i) => i.fileName);

    // Nenhum arquivo sensível pode aparecer nos candidatos
    for (const forbidden of [
      'Local State',
      'Login Data',
      'Cookies',
      'Web Data',
      'Bookmarks',
      'History',
      'Preferences',
      'Session_1',
      'logins.json',
      'key4.db',
      'cookies.sqlite',
      'places.sqlite',
      'sessionstore.jsonlz4'
    ]) {
      expect(matchedNames).not.toContain(forbidden);
    }

    // Todos os caches e relatórios esperados foram detectados
    expect(matchedNames.sort()).toEqual([
      'abc',
      'c1.dmp',
      'data_0',
      'entry1',
      'f_0001',
      'gx_cache',
      'old.dmp',
      'sc.bin'
    ]);
  });
});
