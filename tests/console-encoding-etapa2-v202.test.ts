import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decodeCp437,
  decodeCp850,
  decodeCp852,
  decodeOemConsoleBuffer,
  getActiveOemCodePage,
  parseOemCodePageOutput,
  sanitizeConsoleOutput,
  setCachedOemCodePageForTest
} from '@core/security/console-encoding';
import { parsePingOutput } from '@core/network/network-service';

const runBinaryMock = vi.fn();

vi.mock('@core/security/exec', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@core/security/exec')>();
  return {
    ...actual,
    runBinary: (...args: unknown[]) => runBinaryMock(...args)
  };
});

import { WindowsRegistryWriter } from '@core/optimization-engine/registry-writer';

describe('v2.0.2 Etapa 2 — Página de código OEM real, decodificadores e auditoria de binários', () => {
  afterEach(() => {
    runBinaryMock.mockReset();
    setCachedOemCodePageForTest(null);
  });

  it('decodifica corretamente as páginas de código 437, 850, 852, 866, 1252 e 65001', () => {
    // CP437 (en-US): 0x9B = ¢, 0xE0 = α, 0x82 = é, 0xFB = √
    const buf437 = Buffer.from([0x63, 0x61, 0x66, 0x82, 0x20, 0x9b, 0x20, 0xe0, 0x20, 0xfb]);
    expect(decodeCp437(buf437)).toBe('café ¢ α √');
    expect(decodeOemConsoleBuffer(buf437, 437)).toBe('café ¢ α √');

    // CP850 (pt-BR): 0x87 = ç, 0xC6 = ã, 0xA0 = á, 0xE2 = Ô
    const buf850 = Buffer.from([0x41, 0x87, 0xc6, 0x6f, 0x20, 0x4d, 0xa0, 0x78, 0x69, 0x6d, 0x6f]);
    expect(decodeCp850(buf850)).toBe('Ação Máximo');
    expect(decodeOemConsoleBuffer(buf850, 850)).toBe('Ação Máximo');

    // CP852 (Europa Central / Polonês-Tcheco): 0xA5 = ą, 0x86 = ć, 0x88 = ł, 0x9F = č
    const buf852 = Buffer.from([0x7a, 0xa5, 0x86, 0x88, 0x9f]);
    expect(decodeCp852(buf852)).toBe('ząćłč');
    expect(decodeOemConsoleBuffer(buf852, 852)).toBe('ząćłč');

    // CP866 (Cirílico / TextDecoder ibm866): "Тест" = 0x92 0xA5 0xE1 0xE2
    const buf866 = Buffer.from([0x92, 0xa5, 0xe1, 0xe2]);
    expect(decodeOemConsoleBuffer(buf866, 866)).toBe('Тест');

    // CP1252 (Windows-1252 / TextDecoder windows-1252): "€ ação" = 0x80 0x20 0x61 0xE7 0xE3 0x6F
    const buf1252 = Buffer.from([0x80, 0x20, 0x61, 0xe7, 0xe3, 0x6f]);
    expect(decodeOemConsoleBuffer(buf1252, 1252)).toBe('€ ação');

    // CP65001 (UTF-8): "Ação — Тест"
    const buf65001 = Buffer.from('Ação — Тест', 'utf8');
    expect(decodeOemConsoleBuffer(buf65001, 65001)).toBe('Ação — Тест');
  });

  it('cai para CP437 com aviso no log quando a página de código é desconhecida (nunca UTF-8 silencioso)', () => {
    const warnings: string[] = [];
    // Bytes UTF-8 de "ã" (0xC3 0xA3) NÃO devem ser decodificados como UTF-8 quando a página é desconhecida;
    // em CP437: 0xC3 = '├', 0xA3 = 'ú'
    const buf = Buffer.from([0xc3, 0xa3]);
    const decoded = decodeOemConsoleBuffer(buf, 9999, (msg) => warnings.push(msg));
    expect(decoded).toBe('\u251C\u00FA');
    expect(decoded).not.toBe('ã');
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('9999');
    expect(warnings[0]).toContain('CP437');
  });

  it('interpreta OEMCP do Registro e chcp ASCII e mantém a página detectada em cache', () => {
    expect(
      parseOemCodePageOutput('\r\nHKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage\r\n    OEMCP    REG_SZ    850\r\n')
    ).toBe(850);
    expect(parseOemCodePageOutput('Active code page: 437\r\n')).toBe(437);
    expect(parseOemCodePageOutput('Página de código ativa: 850\r\n')).toBe(850);
    expect(parseOemCodePageOutput('sem numero')).toBeNull();

    setCachedOemCodePageForTest(852);
    expect(getActiveOemCodePage()).toBe(852);
    // Usa cache quando codePage não é passado para decodeOemConsoleBuffer
    expect(decodeOemConsoleBuffer(Buffer.from([0xa5, 0x88]))).toBe('ął');
  });

  it('sanitiza stderr/stdout removendo controles, normalizando quebras e limitando tamanho', () => {
    const dirty = '\x00\x07ERRO:\x1B[31m acesso negado\r\nlinha 2\x08\x7F';
    const clean = sanitizeConsoleOutput(dirty, 400);
    expect(clean).toBe('ERRO:[31m acesso negado\nlinha 2');

    const longText = 'A'.repeat(500);
    const capped = sanitizeConsoleOutput(longText, 120);
    expect(capped.length).toBe(120);
    expect(capped.endsWith('…')).toBe(true);
  });

  it('reverte chave e valor inexistentes em pt-BR e en-US por consulta prévia (código de saída), sem depender de texto traduzido', async () => {
    const writer = new WindowsRegistryWriter();

    // 1. deleteKey em pt-BR: reg query retorna exitCode 1 com mensagem CP850 em português
    const ptErr = decodeOemConsoleBuffer(
      Buffer.concat([
        Buffer.from('ERRO: O sistema n', 'ascii'),
        Buffer.from([0xc6]), // ã em CP850
        Buffer.from('o p', 'ascii'),
        Buffer.from([0x93]), // ô em CP850
        Buffer.from('de localizar a chave especificada.', 'ascii')
      ]),
      850
    );
    runBinaryMock.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: ptErr });
    const resPtKey = await writer.deleteKey(
      'HKCU',
      'Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32'
    );
    expect(resPtKey).toEqual({ ok: true });
    expect(runBinaryMock).toHaveBeenCalledTimes(1);
    expect(runBinaryMock).toHaveBeenCalledWith(
      'reg',
      ['query', 'HKCU\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32'],
      { timeoutMs: 5000, encoding: 'oem' }
    );

    // 2. deleteKey em en-US: reg query retorna exitCode 1 com mensagem em inglês
    runBinaryMock.mockResolvedValueOnce({
      exitCode: 1,
      stdout: '',
      stderr: 'ERROR: The system was unable to find the specified registry key or value.'
    });
    const resEnKey = await writer.deleteKey(
      'HKCU',
      'Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32'
    );
    expect(resEnKey).toEqual({ ok: true });

    // 3. deleteValue quando valor não existe em en-US/pt-BR
    runBinaryMock.mockResolvedValueOnce({
      exitCode: 1,
      stdout: '',
      stderr: 'ERROR: The system was unable to find the specified registry key or value.'
    });
    const resVal = await writer.deleteValue('HKCU', 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer', 'TestVal');
    expect(resVal).toEqual({ ok: true });

    // 4. Quando a chave existe (query exitCode 0) mas reg delete falha (ex.: acesso negado), devolve stderr sanitizado
    runBinaryMock
      .mockResolvedValueOnce({ exitCode: 0, stdout: 'HKEY_CURRENT_USER\\...', stderr: '' })
      .mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: '\x07ERRO: Acesso negado.\r\n' });
    const resDenied = await writer.deleteKey(
      'HKCU',
      'Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32'
    );
    expect(resDenied.ok).toBe(false);
    expect(resDenied.error).toBe('ERRO: Acesso negado.');
  });

  it('parsePingOutput funciona em idiomas diversos (pt-BR, en-US, de-DE, ja-JP) sem palavras traduzidas', () => {
    const deOut = [
      'Ping wird ausgeführt für 1.1.1.1 mit 32 Bytes Daten:',
      'Antwort von 1.1.1.1: Bytes=32 Zeit=12ms TTL=57',
      'Antwort von 1.1.1.1: Bytes=32 Zeit<1ms TTL=57'
    ].join('\n');
    const deRes = parsePingOutput(deOut, '1.1.1.1', 2);
    expect(deRes.received).toBe(2);
    expect(deRes.minMs).toBe(0.5);
    expect(deRes.maxMs).toBe(12);

    const jaOut = '1.1.1.1 からの応答: バイト数 =32 時間 =8ms TTL=57';
    const jaRes = parsePingOutput(jaOut, '1.1.1.1', 1);
    expect(jaRes.received).toBe(1);
    expect(jaRes.avgMs).toBe(8);
  });

  it('auditoria estática: exec.ts usa página OEM real e binários de console/PowerShell seguem a política', () => {
    const root = process.cwd();
    const execSrc = fs.readFileSync(path.join(root, 'src/core/security/exec.ts'), 'utf8');
    expect(execSrc).not.toContain('decodeOemConsoleBuffer(b, 850)');
    expect(execSrc).toContain('decodeOemConsoleBuffer(b)');

    const writerSrc = fs.readFileSync(path.join(root, 'src/core/optimization-engine/registry-writer.ts'), 'utf8');
    expect(writerSrc).not.toMatch(/não pôde localizar|unable to find/i);

    const volumeSrc = fs.readFileSync(path.join(root, 'src/core/deep-clean/volume-provider.ts'), 'utf8');
    expect(volumeSrc).toContain('[Console]::OutputEncoding = [Text.Encoding]::UTF8');

    const maintSrc = fs.readFileSync(path.join(root, 'src/core/tools/maintenance-service.ts'), 'utf8');
    expect(maintSrc).toContain('[Console]::OutputEncoding = [Text.Encoding]::UTF8');
    expect(maintSrc).toContain("encoding: binary === 'powershell' ? 'utf8' : 'oem'");

    const driversSrc = fs.readFileSync(path.join(root, 'src/core/drivers-center/drivers-center-service.ts'), 'utf8');
    expect(driversSrc).toContain('[Console]::OutputEncoding = [Text.Encoding]::UTF8');
    expect(driversSrc).not.toMatch(/better match|melhor correspond\[eê\]ncia|j\[aá\] est\[aá\] instalado/i);
  });
});
