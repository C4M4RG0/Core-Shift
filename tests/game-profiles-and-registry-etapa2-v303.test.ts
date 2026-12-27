import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GamingService, type RawGamesDetectPayload } from '@core/gaming/gaming-service';
import { WindowsRegistryReader, type RegistryQueryRunner, type RegistryReader } from '@core/optimization-engine/registry-reader';
import { WindowsRegistryWriter, type RegistryWriter } from '@core/optimization-engine/registry-writer';
import { CoreDatabase } from '@core/storage/database';
import { translateAppError } from '@shared/lib/error-translator';
import type { GameProfileInput, GpuPreferenceMode } from '@shared/types/gaming';

const OLD = 'C:\\Jogos\\A\\old.exe';
const NEW = 'C:\\Jogos\\A\\new.exe';
const HIGH = 'GpuPreference=2;';
const LOW = 'GpuPreference=1;';
const slot = (id: string) => `gaming.prev_gpu_pref:${id}`;

let db: CoreDatabase;
beforeEach(() => {
  db = new CoreDatabase(':memory:');
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

/** Registro falso: cada caminho de `.exe` tem seu valor; `deny` faz a gravação falhar. */
function makeGaming(initial: Record<string, string> = {}, fetcher?: () => Promise<RawGamesDetectPayload>) {
  const reg = new Map(Object.entries(initial));
  const deny = new Set<string>();
  const changes: string[] = [];
  const reader = {
    read: async (_h: string, _k: string, name: string) =>
      reg.has(name) ? { exists: true, type: 'REG_SZ', value: reg.get(name)! } : { exists: false, type: null, value: null }
  } as RegistryReader;
  const change = (name: string, apply: () => void) => {
    if (deny.has(name)) return { ok: false, error: `Falha simulada em ${name.slice(-7)}` };
    changes.push(name);
    apply();
    return { ok: true };
  };
  const writer = {
    write: async (_h: string, _k: string, name: string, _t: string, value: string) => change(name, () => reg.set(name, value)),
    deleteValue: async (_h: string, _k: string, name: string) => change(name, () => reg.delete(name))
  } as unknown as RegistryWriter;
  const svc = new GamingService(db, reader, writer, undefined, fetcher ?? (async () => ({ games: [], gpuPrefs: {}, powerPlans: [] })));
  const save = (gameId: string, exe: string | null, gpu: GpuPreferenceMode = 'high-performance') =>
    svc.saveGameProfile({ gameId, gameName: gameId, platform: 'steam', executablePath: exe, gpuPreference: gpu } as GameProfileInput);
  return { svc, reg, deny, changes, save, exeOf: (id: string) => db.listGameProfiles().find((p) => p.gameId === id)?.executablePath };
}

describe('v3.0.3 Etapa 2 — trocar ou apagar o .exe do perfil', () => {
  it('restaura o antigo, aplica no novo e, ao remover, devolve o original de cada um', async () => {
    const t = makeGaming({ [OLD]: LOW, [NEW]: 'AutoHDREnable=1;' });
    await t.save('a', OLD);
    await t.save('a', NEW);
    expect(Object.fromEntries(t.reg)).toEqual({ [OLD]: LOW, [NEW]: 'AutoHDREnable=1;GpuPreference=2;' });
    await expect(t.svc.deleteGameProfile('a')).resolves.toMatchObject({ deleted: true, gpuState: 'restored' });
    expect(Object.fromEntries(t.reg)).toEqual({ [OLD]: LOW, [NEW]: 'AutoHDREnable=1;' });
  });

  it('falha ao restaurar o antigo mantém perfil, original e o novo intocado', async () => {
    const t = makeGaming({ [OLD]: LOW });
    await t.save('a', OLD);
    t.deny.add(OLD);
    const err = await t.save('a', NEW).catch((e: Error) => e);
    expect(translateAppError(err)).toMatchObject({ code: 'GAME_PROFILE_FAILED', message: expect.stringContaining('Falha simulada') });
    expect(Object.fromEntries(t.reg)).toEqual({ [OLD]: HIGH });
    expect(t.exeOf('a')).toBe(OLD);
    expect(db.getKvState(slot('a'))).toMatchObject({ executablePath: OLD, rawValue: LOW });
  });

  it('falha ao gravar no novo reaplica a preferência no antigo', async () => {
    const t = makeGaming({ [OLD]: LOW });
    await t.save('a', OLD);
    t.deny.add(NEW);
    await expect(t.save('a', NEW)).rejects.toThrow(/foram repostos/);
    expect(Object.fromEntries(t.reg)).toEqual({ [OLD]: HIGH });
    expect(t.exeOf('a')).toBe(OLD);
    expect(db.getKvState(slot('a'))).toMatchObject({ executablePath: OLD, rawValue: LOW });
  });

  it('apagar o caminho do .exe restaura o executável antigo', async () => {
    const t = makeGaming({ [OLD]: LOW });
    await t.save('a', OLD);
    await t.save('a', null);
    expect(Object.fromEntries(t.reg)).toEqual({ [OLD]: LOW });
    expect(t.exeOf('a')).toBeNull();
    expect(db.getKvState(slot('a'))).toBeNull();
  });
});

describe('v3.0.3 Etapa 2 — dois perfis com o mesmo .exe', () => {
  it('remover um mantém a preferência do outro; remover o último devolve o original real', async () => {
    const t = makeGaming({ [OLD]: LOW });
    await t.save('a', OLD);
    await t.save('b', OLD);
    expect(db.getKvState(slot('b'))).toMatchObject({ rawValue: LOW });
    await expect(t.svc.deleteGameProfile('a')).resolves.toMatchObject({ gpuState: 'shared', gpuRestored: false });
    expect(t.reg.get(OLD)).toBe(HIGH);
    await expect(t.svc.deleteGameProfile('b')).resolves.toMatchObject({ gpuState: 'restored' });
    expect(t.reg.get(OLD)).toBe(LOW);
  });

  it('remover o último a gravar reaplica a preferência do que ficou', async () => {
    const t = makeGaming();
    await t.save('a', OLD, 'power-saving');
    await t.save('b', OLD, 'high-performance');
    await t.svc.deleteGameProfile('b');
    expect(t.reg.get(OLD)).toBe(LOW);
    await t.svc.deleteGameProfile('a');
    expect(t.reg.has(OLD)).toBe(false);
  });

  it('trocar o .exe de um deles também não desfaz a preferência do outro', async () => {
    const t = makeGaming();
    await t.save('a', OLD);
    await t.save('b', OLD);
    await t.save('a', NEW);
    expect(Object.fromEntries(t.reg)).toEqual({ [OLD]: HIGH, [NEW]: HIGH });
  });

  it('banco da 3.0.2: corrige o "original" que era um valor gravado pelo próprio app', async () => {
    const t = makeGaming({ [OLD]: LOW });
    await t.save('a', OLD);
    await t.save('b', OLD);
    // Como a 3.0.2 deixava: o segundo perfil guardava o valor do primeiro
    const raw = (db as unknown as { db: { prepare(s: string): { run(...a: unknown[]): void } } }).db;
    raw
      .prepare('UPDATE app_kv_state SET value_json = ?, updated_at = updated_at + 1000 WHERE key = ?')
      .run(JSON.stringify({ executablePath: OLD, existed: true, rawValue: HIGH }), slot('b'));
    await t.svc.deleteGameProfile('a');
    await t.svc.deleteGameProfile('b');
    expect(t.reg.get(OLD)).toBe(LOW);
  });
});

describe('v3.0.3 Etapa 2 — remover o perfil e falhas do banco', () => {
  it('restauração com falha mantém perfil e original para nova tentativa', async () => {
    const t = makeGaming({ [OLD]: LOW });
    await t.save('a', OLD);
    t.deny.add(OLD);
    const err = await t.svc.deleteGameProfile('a').catch((e: Error) => e);
    expect(translateAppError(err).message).toMatch(/não foi removido.*Falha simulada/s);
    expect(t.exeOf('a')).toBe(OLD);
    t.deny.clear();
    await expect(t.svc.deleteGameProfile('a')).resolves.toMatchObject({ deleted: true, gpuState: 'restored' });
    expect(t.reg.get(OLD)).toBe(LOW);
  });

  it('perfil sem .exe é removido sem nada a restaurar', async () => {
    const t = makeGaming();
    await t.save('a', null);
    await expect(t.svc.deleteGameProfile('a')).resolves.toMatchObject({ deleted: true, gpuState: 'none' });
    expect(t.changes).toEqual([]);
  });

  it('banco indisponível: salvar e remover não tocam no Registro', async () => {
    const t = makeGaming();
    db.close();
    const err = await t.save('a', OLD).catch((e: Error) => e);
    expect(translateAppError(err).code).toBe('ORIGINAL_NOT_SAVED');
    await expect(t.svc.deleteGameProfile('a')).rejects.toThrow(/ORIGINAL_NOT_SAVED/);
    expect(t.changes).toEqual([]);
  });

  it('original que não pôde ser gravado: não toca no Registro', async () => {
    const t = makeGaming();
    vi.spyOn(db, 'setKvState').mockImplementation(() => {});
    await expect(t.save('a', OLD)).rejects.toThrow(/ORIGINAL_NOT_SAVED/);
    expect(t.changes).toEqual([]);
  });

  it('perfil que não salva depois do Registro: desfaz a gravação e informa', async () => {
    const t = makeGaming({ [OLD]: LOW });
    const upsert = vi.spyOn(db, 'upsertGameProfile').mockImplementation(() => { throw new Error('disk full'); });
    await expect(t.save('a', OLD)).rejects.toThrow(/foram repostos/);
    expect(t.reg.get(OLD)).toBe(LOW);
    expect(db.getKvState(slot('a'))).toBeNull();

    upsert.mockImplementation(() => { t.deny.add(OLD); throw new Error('disk full'); });
    await expect(t.save('a', OLD)).rejects.toThrow(/não foi possível repor/i);
    // Sem reversão, o original continua guardado
    expect(db.getKvState(slot('a'))).toMatchObject({ rawValue: LOW });
  });

  it('perfil que não pôde ser apagado do banco: a preferência é reaplicada', async () => {
    const t = makeGaming({ [OLD]: LOW });
    await t.save('a', OLD);
    vi.spyOn(db, 'deleteGameProfile').mockImplementation(() => { throw new Error('locked'); });
    await expect(t.svc.deleteGameProfile('a')).rejects.toThrow(/não foi removido/);
    expect(t.reg.get(OLD)).toBe(HIGH);
    expect(db.getKvState(slot('a'))).toMatchObject({ rawValue: LOW });
  });
});

describe('v3.0.3 Etapa 2 — leitura do Registro com código 0 e texto não reconhecido', () => {
  const EXE = 'D:\\Jogos\\東方\\game.exe';
  const GARBLED = '\r\nHKEY_CURRENT_USER\\Software\\X\r\n    D:\\Jogos\\??\\game.exe    REG_SZ    GpuPreference=1;\r\n';
  const runner = (stdout: string, probe: object) =>
    vi.fn<RegistryQueryRunner>(async (bin) => ({ exitCode: 0, stderr: '', stdout: bin === 'reg' ? stdout : JSON.stringify(probe) }));
  const read = (probe: object, name = EXE, stdout = GARBLED) => new WindowsRegistryReader(runner(stdout, probe)).read('HKCU', 'Software\\X', name);

  it('lê tipo e dados pela consulta independente do idioma', async () => {
    expect(await read({ status: 'EXISTS', type: 'REG_SZ', value: LOW })).toEqual({ exists: true, type: 'REG_SZ', value: LOW });
    expect(await read({ status: 'EXISTS', type: 'REG_DWORD', value: 4294967295 })).toEqual({ exists: true, type: 'REG_DWORD', value: 4294967295 });
  });

  it('valor ausente, acesso negado, dados ilegíveis e dúvida têm resultados distintos', async () => {
    expect(await read({ status: 'NOT_FOUND' })).toEqual({ exists: false, type: null, value: null });
    expect((await read({ status: 'ACCESS_DENIED' })).error).toMatch(/Acesso negado/);
    expect((await read({ status: 'EXISTS', type: 'REG_BINARY', value: null })).error).toMatch(/existe.*não pôde ser lido/);
    expect((await read({ status: 'EXISTS', type: 'REG_DWORD', value: 'x' })).error).toMatch(/não pôde ser lido/);
    expect((await read({ status: 'UNKNOWN' })).error).toBeTruthy();
  });

  it('valor padrão não definido continua sendo ausência, sem segunda consulta', async () => {
    for (const label of ['(Padrão)    REG_SZ    (valor não definido)', '(Default)    REG_SZ    (value not set)']) {
      const run = runner(`\r\nHKEY_CURRENT_USER\\X\r\n    ${label}\r\n`, { status: 'UNKNOWN' });
      expect(await new WindowsRegistryReader(run).read('HKCU', 'X', '')).toEqual({ exists: false, type: null, value: null });
      expect(run).toHaveBeenCalledTimes(1);
    }
  });

  it('excluir o valor padrão com texto não reconhecido só conclui com a ausência confirmada', async () => {
    const absent = runner('???', { status: 'NOT_FOUND' });
    expect(await new WindowsRegistryWriter(absent).deleteValue('HKCU', 'X', '')).toEqual({ ok: true });
    expect(absent.mock.calls.some((c) => c[1][0] === 'delete')).toBe(false);
    const present = runner('???', { status: 'EXISTS', type: 'REG_SZ', value: 'x' });
    await new WindowsRegistryWriter(present).deleteValue('HKCU', 'X', '');
    expect(present.mock.calls.some((c) => c[1][0] === 'delete')).toBe(true);
  });

  it.skipIf(process.platform !== 'win32')('script real lê texto e número de valores do Windows (somente leitura)', async () => {
    const { runBinary } = await import('@core/security/exec');
    const reader = new WindowsRegistryReader((bin, args, o) =>
      bin === 'reg' ? Promise.resolve({ exitCode: 0, stdout: '???', stderr: '' }) : runBinary(bin, args, { ...o, timeoutMs: 60_000 })
    );
    const key = 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion';
    const [name, major, missing] = await Promise.all([
      reader.read('HKLM', key, 'ProductName'),
      reader.read('HKLM', key, 'CurrentMajorVersionNumber'),
      reader.read('HKLM', key, 'CoreShift 東方')
    ]);
    expect(name).toMatchObject({ exists: true, type: 'REG_SZ', value: expect.stringContaining('Windows') });
    expect(major).toEqual({ exists: true, type: 'REG_DWORD', value: 10 });
    expect(missing).toEqual({ exists: false, type: null, value: null });
  }, 90_000);
});

describe('v3.0.3 Etapa 2 — falha na detecção de jogos', () => {
  it('falha total é informada e os perfis salvos continuam visíveis', async () => {
    const t = makeGaming({}, async () => { throw new Error('TIMEOUT'); });
    await t.save('steam-1', OLD);
    const s = await t.svc.getStatus();
    expect(s.detection).toEqual({ status: 'failed', failedSections: [] });
    expect(s.games).toEqual([expect.objectContaining({ id: 'steam-1', executablePath: OLD, gpuPreference: 'high-performance' })]);
    expect(s.games[0]!.profile).not.toBeNull();
  });

  it('falha em uma loja mantém as demais e só completa com os perfis dessa loja', async () => {
    let failedSections: string[] = ['steam'];
    const t = makeGaming({}, async () => ({
      games: [{ id: 'epic-1', name: 'E', platform: 'epic', installDir: null, executablePath: null }],
      gpuPrefs: {}, powerPlans: [], failedSections
    }));
    await t.save('steam-1', null);
    const partial = await t.svc.getStatus();
    expect(partial.detection).toEqual({ status: 'partial', failedSections: ['steam'] });
    expect(partial.games.map((g) => g.id).sort()).toEqual(['epic-1', 'steam-1']);
    failedSections = [];
    const ok = await t.svc.getStatus();
    expect(ok.detection.status).toBe('ok');
    expect(ok.games.map((g) => g.id)).toEqual(['epic-1']);
  });
});

describe('v3.0.3 Etapa 2 — mensagens da tela de Jogos', () => {
  it('separa GPU restaurada, nada a restaurar e .exe usado por outro perfil', async () => {
    const { profileRemovedMessage } = await import('@renderer/lib/gaming-messages');
    const base = { deleted: true, gpuRestored: false };
    const texts = (['restored', 'none', 'shared'] as const).map((gpuState) => profileRemovedMessage('Jogo', { ...base, gpuState }));
    expect(texts[0]).toMatch(/restaurada/);
    expect(texts[1]).toMatch(/Não havia preferência de GPU/);
    expect(texts[2]).toMatch(/outro perfil/);
    const page = readFileSync('src/renderer/pages/GamingPage.tsx', 'utf8');
    expect(page).toContain('profileRemovedMessage(game.name, res)');
    expect(page.match(/translateAppError\(err, 'Perfil do jogo'\)/g)).toHaveLength(2);
  });

  it('o aviso de detecção oferece Reescanear e nomeia o que falhou', async () => {
    const { GamesDetectionNotice } = await import('@renderer/components/GamesDetectionNotice');
    const render = (detection: { status: 'ok' | 'partial' | 'failed'; failedSections: string[] }) =>
      renderToStaticMarkup(React.createElement(GamesDetectionNotice, { detection, loading: false, onRescan: () => {} }));
    expect(render({ status: 'ok', failedSections: [] })).toBe('');
    expect(render({ status: 'failed', failedSections: [] })).toMatch(/A detecção de jogos falhou.*Reescanear/s);
    expect(render({ status: 'partial', failedSections: ['steam', 'power-plans'] })).toMatch(/Steam, planos de energia.*Reescanear/s);
    expect(readFileSync('src/renderer/pages/GamingPage.tsx', 'utf8')).toContain('<GamesDetectionNotice');
  });
});

describe.skipIf(process.platform !== 'win32')('v3.0.3 Etapa 2 — games-detect.ps1 informa as seções que falharam', () => {
  const script = readFileSync('scripts/powershell/games-detect.ps1', 'utf8');
  // Cmdlets falsos: nenhuma pasta, disco ou chave real do computador é lida
  async function run(fail: string): Promise<{ games: Array<{ platform: string }>; failedSections: string[] }> {
    const fake = `
function Get-ItemProperty { [CmdletBinding()] param($Path, $Name)
  if ('${fail}' -and "$Path" -like '*${fail}*') { Write-Error -Exception (New-Object System.UnauthorizedAccessException 'negado'); return }
  if ("$Path" -like '*GOG*') { return [pscustomobject]@{ gameID='1'; gameName='Jogo GOG'; path='C:\\\\G'; exe='' } }
  Write-Error -Exception (New-Object System.Management.Automation.ItemNotFoundException 'ausente') }
function Test-Path { [CmdletBinding()] param($Path) $false }
function Get-ChildItem { [CmdletBinding()] param($Path, $Filter, [switch]$File, [switch]$Directory) }
function Get-Content { [CmdletBinding()] param($Path, [switch]$Raw, $Encoding) }
function Get-CimInstance { [CmdletBinding()] param($Namespace, $ClassName, $Filter, $OperationTimeoutSec)
  if ($ClassName -eq 'Win32_PowerPlan') { [pscustomobject]@{ InstanceID='381b4222-f694-41f0-9685-ff5bb260df2e'; ElementName='P'; IsActive=$true } }
  elseif ('${fail}' -eq 'disk') { throw 'WMI' } }
`;
    const encoded = Buffer.from(fake + script, 'utf16le').toString('base64');
    const { stdout } = await promisify(execFile)('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded]);
    return JSON.parse(stdout);
  }

  it.each<[string, string, string[]]>([
    ['lojas não instaladas não são erro', '', []],
    ['acesso negado na Ubisoft', 'Ubisoft', ['ubisoft']],
    ['acesso negado na Steam', 'Valve', ['steam']],
    ['falha ao listar discos', 'disk', ['xbox']]
  ])('%s', async (_label, fail, expected) => {
    const out = await run(fail);
    expect(out.failedSections).toEqual(expected);
    expect(out.games.map((g) => g.platform)).toEqual(['gog']);
  });

  it('não resta catch vazio no script', () => {
    expect(script).not.toMatch(/catch\s*\{\s*\}/);
  });
});
