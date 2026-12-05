import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseWinapp2Subset } from '@core/deep-clean/winapp2-parser';
import { DeepCleanSessionController } from '@core/deep-clean/session-controller';

const tmpDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Deep Clean — Rodada 4.5 (Parser declarativo opcional Winapp2)', () => {
  it('aceita subconjunto seguro (DetectFile, FileKey, ExcludeKey, Warning) e bloqueia RegKey, scripts, variáveis desconhecidas e raízes proibidas', () => {
    const fakeLocal = makeTempDir('coreshift-w2-local-');
    const fakeUser = makeTempDir('coreshift-w2-user-');

    const sampleIni = `
; Exemplo Winapp2 de teste
[MeuApp Cache *]
DetectFile=%LocalAppData%\\MeuApp
FileKey1=%LocalAppData%\\MeuApp\\Cache|*.tmp;*.log|RECURSE
ExcludeKey1=FILE|%LocalAppData%\\MeuApp\\Cache\\|keep.log
Warning=Pode limpar logs recentes do MeuApp.

[Bloqueado RegKey *]
DetectFile=%LocalAppData%\\AppReg
RegKey1=HKCU\\Software\\AppReg\\MRU
FileKey1=%LocalAppData%\\AppReg\\Cache|*.*

[Bloqueado Script *]
ScriptKey1=powershell.exe -c whoami
FileKey1=%LocalAppData%\\AppScript\\Cache|*.*

[Bloqueado Variavel Desconhecida *]
FileKey1=%UNKNOWN_SECRET%\\Cache|*.*

[Bloqueado System32 *]
FileKey1=%SystemRoot%\\System32|*.dll

[Bloqueado Raiz Ampla *]
FileKey1=%UserProfile%|*.*

[Bloqueado Traversal *]
FileKey1=%LocalAppData%\\..\\Windows\\Temp|*.*
`;

    const parsed = parseWinapp2Subset(sampleIni, 'custom-winapp2.ini', {
      LOCALAPPDATA: fakeLocal,
      USERPROFILE: fakeUser,
      SystemRoot: 'C:\\Windows'
    });

    expect(parsed.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed.acceptedRules).toHaveLength(1);
    expect(parsed.rejectedEntries).toHaveLength(6);

    const rule = parsed.acceptedRules[0]!;
    expect(rule.origin).toBe('external-winapp2');
    expect(rule.category).toBe('external-catalog');
    expect(rule.license).toContain('CC-BY-SA-4.0');
    expect(rule.risk).toBe('advanced'); // porque tem Warning=
    expect(rule.excludePatterns).toContain('keep.log');
  });

  it('separa importação (inativo por padrão) de ativação e passa pela prévia respeitando ExcludeKey', async () => {
    const fakeLocal = makeTempDir('coreshift-w2-run-');
    const cacheDir = path.join(fakeLocal, 'SampleTool', 'Cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, 'trash.tmp'), '12345', 'utf8');
    fs.writeFileSync(path.join(cacheDir, 'keep.tmp'), 'preservar', 'utf8');

    const ini = `
[SampleTool *]
DetectFile=%LocalAppData%\\SampleTool
FileKey1=%LocalAppData%\\SampleTool\\Cache|*.tmp|RECURSE
ExcludeKey1=FILE|%LocalAppData%\\SampleTool\\Cache\\|keep.tmp
`;

    const ctrl = new DeepCleanSessionController(undefined, [], () => ({ LOCALAPPDATA: fakeLocal }));
    const imported = ctrl.importExternalWinapp2(ini, 'winapp2-sample.ini');
    expect(imported.installed).toBe(true);
    expect(imported.enabled).toBe(false);
    expect(imported.acceptedCount).toBe(1);

    // Desativado por padrão: varredura não deve retornar candidatos externos
    const scanDisabled = await ctrl.runScanToCompletion({ mode: 'deep' });
    expect(scanDisabled.matchedCandidates).toBe(0);

    // Após ativação explícita: entra na varredura profunda respeitando ExcludeKey
    const enabledStatus = ctrl.setExternalCatalogEnabled(true);
    expect(enabledStatus.enabled).toBe(true);

    const scanEnabled = await ctrl.runScanToCompletion({ mode: 'deep' });
    expect(scanEnabled.matchedCandidates).toBe(1);
    const page = ctrl.getPage({ sessionId: scanEnabled.sessionId, limit: 10 });
    expect(page.items.map((i) => i.fileName)).toEqual(['trash.tmp']);
  });
});
