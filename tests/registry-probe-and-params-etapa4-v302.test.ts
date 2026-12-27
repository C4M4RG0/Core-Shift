import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WindowsRegistryReader, type RegistryQueryRunner } from '@core/optimization-engine/registry-reader';
import { WindowsRegistryWriter } from '@core/optimization-engine/registry-writer';
import { runBinary } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const KEY = 'Software\\CoreShift\\Teste';
const HOSTILE = [
  "C:\\Jogos\\Assassin's Creed\\a.exe",
  'C:\\Jogos\\Assassin\u2019s Creed\\a.exe',
  'C:\\Jogos\\x\u2019,$sentinel); Write-Output INJETADO; $z=(\u2019a.exe',
  'C:\\Jogos\\\u2018a\u201A\u201B$(1+1)`n; (é ção) {b} & c.exe',
  'C:\\ゲーム\\ação 🎮.exe'
];
const unknownReg = { exitCode: 1, stdout: '', stderr: 'FEHLER: Schluessel wurde nicht gefunden.' };

/** Só o `reg` é falso (idioma desconhecido); a resposta do PowerShell vem de `answer`. */
function fakeRunner(answer: { exitCode: number; stdout: string }) {
  return vi.fn<RegistryQueryRunner>(async (bin) => (bin === 'reg' ? unknownReg : { ...answer, stderr: '' }));
}
const status = (value: string, exitCode = 0) => ({ exitCode, stdout: JSON.stringify({ status: value }) });

describe('v3.0.2 Etapa 4 — consulta reserva do Registro', () => {
  it('o nome nunca entra no código: vai como dado ASCII pela entrada padrão', async () => {
    for (const name of HOSTILE) {
      const runner = fakeRunner(status('NOT_FOUND'));
      expect(await new WindowsRegistryReader(runner).read('HKCU', KEY, name)).toEqual({ exists: false, type: null, value: null });
      const [, args, options] = runner.mock.calls.find((c) => c[0] === 'powershell')!;
      expect(args.join(' ')).not.toContain('Jogos');
      const [params, ...script] = options!.input!.split('\n');
      expect(JSON.parse(params!)).toMatchObject({ Name: name, Key: KEY, Hive: 'HKCU' });
      expect(params).toMatch(/^[\x20-\x7E]+$/);
      expect(script.join('\n')).not.toContain('Jogos');
    }
  });

  it.each<[string, { exitCode: number; stdout: string }, RegExp | null]>([
    ['ausente', status('NOT_FOUND'), null],
    ['acesso negado', status('ACCESS_DENIED'), /Acesso negado/],
    ['existe, mas o reg falhou', status('EXISTS'), /FEHLER/],
    ['falha desconhecida', status('UNKNOWN'), /FEHLER/],
    ['resposta certa com código de erro', status('NOT_FOUND', 1), /FEHLER/],
    ['resposta fora do formato', { exitCode: 0, stdout: 'INJETADO\r\nNOT_FOUND' }, /FEHLER/]
  ])('leitura e exclusão com resultado distinto: %s', async (_label, answer, error) => {
    const read = await new WindowsRegistryReader(fakeRunner(answer)).read('HKCU', KEY, 'x');
    expect(read.exists).toBe(false);
    if (error) expect(read.error).toMatch(error);
    else expect(read.error).toBeUndefined();

    for (const op of ['deleteValue', 'deleteKey'] as const) {
      const runner = fakeRunner(answer);
      const writer = new WindowsRegistryWriter(runner);
      const res = op === 'deleteValue' ? await writer.deleteValue('HKCU', KEY, 'x') : await writer.deleteKey('HKCU', `${KEY}\\Sub`);
      expect(res.ok).toBe(error === null);
      if (error) expect(res.error).toBeTruthy();
      expect(runner.mock.calls.some((c) => c[1][0] === 'delete')).toBe(false);
    }
  });

  it('nenhum script do projeto recebe texto variável, exceto identificadores validados', () => {
    const offenders: string[] = [];
    for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'))) {
      const src = readFileSync(join('src', file), 'utf8');
      for (const m of src.matchAll(/'-Command',\s*(`[^`]*`|[A-Za-z_]\w*)/g)) {
        const allowed = ['BOOTSTRAP', 'Math.trunc(pid)', "Remove-AppxPackage -Package '${packageFullName}'"];
        if (/^[A-Za-z_]/.test(m[1]!) || m[1]!.includes('${')) {
          if (!allowed.some((a) => m[1]!.includes(a))) offenders.push(`${file}: ${m[1]!.slice(0, 80)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe.skipIf(process.platform !== 'win32')('v3.0.2 Etapa 4 — PowerShell real, somente leitura', () => {
  const reader = new WindowsRegistryReader((bin, args, opts) =>
    // Prazo folgado: aqui se prova o conteúdo da resposta, não a velocidade do PC
    bin === 'reg' ? Promise.resolve(unknownReg) : runBinary(bin, args, { ...opts, timeoutMs: 60_000 })
  );

  it('nomes com aspas, $, crase, ; e acentos não viram código e são dados como ausentes', async () => {
    for (const name of HOSTILE) {
      expect(await reader.read('HKCU', 'Software', name)).toEqual({ exists: false, type: null, value: null });
    }
  }, 330_000);

  it('chave ausente é ausência; valor que existe nunca é dado como ausente', async () => {
    const missing = await reader.read('HKCU', 'Software\\CoreShift Inexistente \u2019ção', 'x');
    expect(missing.error).toBeUndefined();
    const present = await reader.read('HKLM', 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion', 'ProductName');
    expect(present.error).toBeTruthy();
  });

  it('parâmetros com acentos e aspas curvas chegam intactos ao script', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'coreshift-v302-e4-'));
    tempDirs.push(dir);
    const sub = join(dir, 'Usuário José \u2019ção');
    mkdirSync(sub);
    const exe = join(sub, 'teste.exe');
    copyFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'whoami.exe'), exe);
    const res = await runScriptJson<{ status: string }>('verify-signature', { FilePath: exe });
    expect(res.status).not.toBe('FileNotFound');
  });
});
