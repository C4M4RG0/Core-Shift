import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { enumerateRuleRoot } from '@core/deep-clean/enumerator';
import { parseWinapp2Subset } from '@core/deep-clean/winapp2-parser';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('v3.0.1 Etapa 3 — Exclusões do catálogo Winapp2 (acima, igual, abaixo e fora da raiz)', () => {
  it('exclusão PATH acima da raiz com padrão protege arquivos na raiz e em subpastas (inclusive com variáveis diferentes e barra final)', async () => {
    const base = makeTempDir('coreshift-v301-e3-above-');
    const localAppData = join(base, 'AppData', 'Local');
    const cacheDir = join(localAppData, 'App', 'Cache');
    const deepSub = join(cacheDir, 'nested');
    mkdirSync(deepSub, { recursive: true });
    writeFileSync(join(cacheDir, 'a.db'), 'keep-db');
    writeFileSync(join(cacheDir, 'b.tmp'), 'delete-tmp');
    writeFileSync(join(deepSub, 'c.db'), 'keep-nested-db');
    writeFileSync(join(deepSub, 'd.tmp'), 'delete-nested-tmp');

    const env: NodeJS.ProcessEnv = {
      USERPROFILE: base,
      LOCALAPPDATA: localAppData
    };

    const ini = [
      '[App Cache*]',
      'FileKey1=%LocalAppData%\\App\\Cache|*.*|RECURSE',
      // Variável diferente (%UserProfile%\AppData\Local\App\) apontando para a mesma pasta acima da raiz + barra final + caixa mista
      'ExcludeKey1=PATH|%UserProfile%\\AppData\\Local\\APP\\|*.db'
    ].join('\r\n');

    const parsed = parseWinapp2Subset(ini, 'test.ini', env);
    expect(parsed.rejectedEntries).toHaveLength(0);
    expect(parsed.acceptedRules).toHaveLength(1);

    const scan = await enumerateRuleRoot(cacheDir, parsed.acceptedRules[0]!, new AbortController().signal);
    const names = scan.files.map((c) => c.fileName).sort();
    expect(names).toEqual(['b.tmp', 'd.tmp']);
  });

  it('exclusão PATH acima da raiz SEM padrão protege a raiz inteira e gera 0 candidatos', async () => {
    const base = makeTempDir('coreshift-v301-e3-above-all-');
    const localAppData = join(base, 'AppData', 'Local');
    const cacheDir = join(localAppData, 'App', 'Cache');
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(join(cacheDir, 'a.tmp'), 'must-stay');
    writeFileSync(join(cacheDir, 'b.log'), 'must-stay');

    const env: NodeJS.ProcessEnv = {
      USERPROFILE: base,
      LOCALAPPDATA: localAppData
    };

    const ini = [
      '[App Protected*]',
      'FileKey1=%LocalAppData%\\App\\Cache|*.*|RECURSE',
      'ExcludeKey1=PATH|%LocalAppData%\\App\\'
    ].join('\r\n');

    const parsed = parseWinapp2Subset(ini, 'test.ini', env);
    expect(parsed.rejectedEntries).toHaveLength(0);
    expect(parsed.acceptedRules).toHaveLength(1);

    const scan = await enumerateRuleRoot(cacheDir, parsed.acceptedRules[0]!, new AbortController().signal);
    expect(scan.files).toHaveLength(0);
  });

  it('pastas de nome parecido (App vs App2) NÃO interferem, exclusão igual/abaixo funciona e ExcludeKey inválido rejeita a seção', async () => {
    const base = makeTempDir('coreshift-v301-e3-boundary-');
    const localAppData = join(base, 'AppData', 'Local');
    const app2Cache = join(localAppData, 'App2', 'Cache');
    const app2KeepSub = join(app2Cache, 'keep');
    mkdirSync(app2KeepSub, { recursive: true });
    writeFileSync(join(app2Cache, 'clean.tmp'), 'clean-me');
    writeFileSync(join(app2Cache, 'stay.ini'), 'stay-root');
    writeFileSync(join(app2KeepSub, 'protected.tmp'), 'stay-sub');

    const env: NodeJS.ProcessEnv = {
      USERPROFILE: base,
      LOCALAPPDATA: localAppData
    };

    const ini = [
      '[App2 Cache*]',
      'FileKey1=%LocalAppData%\\App2\\Cache|*.*|RECURSE',
      // Fora da raiz com nome parecido: App NÃO pode alcançar App2!
      'ExcludeKey1=PATH|%LocalAppData%\\App\\',
      // Igual à raiz com padrão
      'ExcludeKey2=FILE|%LocalAppData%\\App2\\Cache|*.ini',
      // Abaixo da raiz sem padrão
      'ExcludeKey3=PATH|%LocalAppData%\\App2\\Cache\\keep',
      '',
      '[Broken Section*]',
      'FileKey1=%LocalAppData%\\App2\\Cache|*.tmp',
      'ExcludeKey1=REG|HKCU\\Software\\Foo'
    ].join('\r\n');

    const parsed = parseWinapp2Subset(ini, 'test.ini', env);
    // Seção com ExcludeKey não interpretável é rejeitada com motivo
    expect(parsed.rejectedEntries.some((r) => r.section === 'Broken Section*' && /ExcludeKey/i.test(r.reason))).toBe(true);
    expect(parsed.acceptedRules).toHaveLength(1);

    const scan = await enumerateRuleRoot(app2Cache, parsed.acceptedRules[0]!, new AbortController().signal);
    const names = scan.files.map((c) => c.fileName);
    expect(names).toEqual(['clean.tmp']);
  });
});
