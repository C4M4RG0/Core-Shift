import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Decodificação segura de saída de binários de console do Windows
 * com detecção em cache da página de código OEM ativa (HKLM\...\CodePage\OEMCP),
 * tabelas próprias para CP437/CP850/CP852, TextDecoder para páginas suportadas
 * pelo Node/Electron (866, 1252, 65001, etc.) e sanitização de mensagens de console.
 */

// Tabela Unicode completa para bytes 0x80..0xFF da página de código OEM CP437 (DOS EUA / en-US)
const CP437_HIGH: readonly string[] = [
  '\u00C7', '\u00FC', '\u00E9', '\u00E2', '\u00E4', '\u00E0', '\u00E5', '\u00E7',
  '\u00EA', '\u00EB', '\u00E8', '\u00EF', '\u00EE', '\u00EC', '\u00C4', '\u00C5',
  '\u00C9', '\u00E6', '\u00C6', '\u00F4', '\u00F6', '\u00F2', '\u00FB', '\u00F9',
  '\u00FF', '\u00D6', '\u00DC', '\u00A2', '\u00A3', '\u00A5', '\u20A7', '\u0192',
  '\u00E1', '\u00ED', '\u00F3', '\u00FA', '\u00F1', '\u00D1', '\u00AA', '\u00BA',
  '\u00BF', '\u2310', '\u00AC', '\u00BD', '\u00BC', '\u00A1', '\u00AB', '\u00BB',
  '\u2591', '\u2592', '\u2593', '\u2502', '\u2524', '\u2561', '\u2562', '\u2556',
  '\u2555', '\u2563', '\u2551', '\u2557', '\u255D', '\u255C', '\u255B', '\u2510',
  '\u2514', '\u2534', '\u252C', '\u251C', '\u2500', '\u253C', '\u255E', '\u255F',
  '\u255A', '\u2554', '\u2569', '\u2566', '\u2560', '\u2550', '\u256C', '\u2567',
  '\u2568', '\u2564', '\u2565', '\u2559', '\u2558', '\u2552', '\u2553', '\u256B',
  '\u256A', '\u2518', '\u250C', '\u2588', '\u2584', '\u258C', '\u2590', '\u2580',
  '\u03B1', '\u00DF', '\u0393', '\u03C0', '\u03A3', '\u03C3', '\u00B5', '\u03C4',
  '\u03A6', '\u0398', '\u03A9', '\u03B4', '\u221E', '\u03C6', '\u03B5', '\u2229',
  '\u2261', '\u00B1', '\u2265', '\u2264', '\u2320', '\u2321', '\u00F7', '\u2248',
  '\u00B0', '\u2219', '\u00B7', '\u221A', '\u207F', '\u00B2', '\u25A0', '\u00A0'
];

// Tabela Unicode completa para bytes 0x80..0xFF da página de código OEM CP850 (Windows pt-BR / Europa Ocidental)
const CP850_HIGH: readonly string[] = [
  '\u00C7', '\u00FC', '\u00E9', '\u00E2', '\u00E4', '\u00E0', '\u00E5', '\u00E7',
  '\u00EA', '\u00EB', '\u00E8', '\u00EF', '\u00EE', '\u00EC', '\u00C4', '\u00C5',
  '\u00C9', '\u00E6', '\u00C6', '\u00F4', '\u00F6', '\u00F2', '\u00FB', '\u00F9',
  '\u00FF', '\u00D6', '\u00DC', '\u00F8', '\u00A3', '\u00D8', '\u00D7', '\u0192',
  '\u00E1', '\u00ED', '\u00F3', '\u00FA', '\u00F1', '\u00D1', '\u00AA', '\u00BA',
  '\u00BF', '\u00AE', '\u00AC', '\u00BD', '\u00BC', '\u00A1', '\u00AB', '\u00BB',
  '\u2591', '\u2592', '\u2593', '\u2502', '\u2524', '\u00C1', '\u00C2', '\u00C0',
  '\u00A9', '\u2563', '\u2551', '\u2557', '\u255D', '\u00A2', '\u00A5', '\u2510',
  '\u2514', '\u2534', '\u252C', '\u251C', '\u2500', '\u253C', '\u00E3', '\u00C3',
  '\u255A', '\u2554', '\u2569', '\u2566', '\u2560', '\u2550', '\u256C', '\u00A4',
  '\u00F0', '\u00D0', '\u00CA', '\u00CB', '\u00C8', '\u0131', '\u00CD', '\u00CE',
  '\u00CF', '\u2518', '\u250C', '\u2588', '\u2584', '\u00A6', '\u00CC', '\u2580',
  '\u00D3', '\u00DF', '\u00D4', '\u00D2', '\u00F5', '\u00D5', '\u00B5', '\u00FE',
  '\u00DE', '\u00DA', '\u00DB', '\u00D9', '\u00FD', '\u00DD', '\u00AF', '\u00B4',
  '\u00AD', '\u00B1', '\u2017', '\u00BE', '\u00B6', '\u00A7', '\u00F7', '\u00B8',
  '\u00B0', '\u00A8', '\u00B7', '\u00B9', '\u00B3', '\u00B2', '\u25A0', '\u00A0'
];

// Tabela Unicode completa para bytes 0x80..0xFF da página de código OEM CP852 (Europa Central / Latin-2)
const CP852_HIGH: readonly string[] = [
  '\u00C7', '\u00FC', '\u00E9', '\u00E2', '\u00E4', '\u016F', '\u0107', '\u00E7',
  '\u0142', '\u00EB', '\u0150', '\u0151', '\u00EE', '\u0179', '\u00C4', '\u0106',
  '\u00C9', '\u0139', '\u013A', '\u00F4', '\u00F6', '\u013D', '\u013E', '\u015A',
  '\u015B', '\u00D6', '\u00DC', '\u0164', '\u0165', '\u0141', '\u00D7', '\u010D',
  '\u00E1', '\u00ED', '\u00F3', '\u00FA', '\u0104', '\u0105', '\u017D', '\u017E',
  '\u0118', '\u0119', '\u00AC', '\u017A', '\u010C', '\u015F', '\u00AB', '\u00BB',
  '\u2591', '\u2592', '\u2593', '\u2502', '\u2524', '\u00C1', '\u00C2', '\u011A',
  '\u015E', '\u2563', '\u2551', '\u2557', '\u255D', '\u017B', '\u017C', '\u2510',
  '\u2514', '\u2534', '\u252C', '\u251C', '\u2500', '\u253C', '\u0102', '\u0103',
  '\u255A', '\u2554', '\u2569', '\u2566', '\u2560', '\u2550', '\u256C', '\u00A4',
  '\u0111', '\u0110', '\u010E', '\u00CB', '\u010F', '\u0147', '\u00CD', '\u00CE',
  '\u011B', '\u2518', '\u250C', '\u2588', '\u2584', '\u0162', '\u016E', '\u2580',
  '\u00D3', '\u00DF', '\u00D4', '\u0143', '\u0144', '\u0148', '\u0160', '\u0161',
  '\u0154', '\u00DA', '\u0155', '\u0170', '\u00FD', '\u00DD', '\u0163', '\u00B4',
  '\u00AD', '\u02DD', '\u02DB', '\u02C7', '\u02D8', '\u00A7', '\u00F7', '\u00B8',
  '\u00B0', '\u00A8', '\u02D9', '\u0171', '\u0158', '\u0159', '\u25A0', '\u00A0'
];

// Páginas de código suportadas nativamente por TextDecoder no Node.js / Electron
const TEXT_DECODER_LABELS: Readonly<Record<number, string>> = {
  65001: 'utf-8',
  866: 'ibm866',
  874: 'windows-874',
  932: 'shift_jis',
  936: 'gbk',
  949: 'euc-kr',
  950: 'big5',
  1250: 'windows-1250',
  1251: 'windows-1251',
  1252: 'windows-1252',
  1253: 'windows-1253',
  1254: 'windows-1254',
  1255: 'windows-1255',
  1256: 'windows-1256',
  1257: 'windows-1257',
  1258: 'windows-1258'
};

function decodeSingleByteTable(buf: Buffer, highTable: readonly string[]): string {
  let out = '';
  for (let i = 0; i < buf.length; i += 1) {
    const b = buf[i]!;
    out += b < 0x80 ? String.fromCharCode(b) : highTable[b - 0x80] ?? '?';
  }
  return out;
}

export function decodeCp437(buf: Buffer): string {
  return decodeSingleByteTable(buf, CP437_HIGH);
}

export function decodeCp850(buf: Buffer): string {
  return decodeSingleByteTable(buf, CP850_HIGH);
}

export function decodeCp852(buf: Buffer): string {
  return decodeSingleByteTable(buf, CP852_HIGH);
}

let cachedOemCodePage: number | null = null;

/** Interpreta a página de código numérica a partir da saída ASCII de `reg query ...\CodePage /v OEMCP` ou `chcp`. */
export function parseOemCodePageOutput(raw: string): number | null {
  const regMatch = raw.match(/\bOEMCP\s+REG_SZ\s+(\d+)\b/i);
  if (regMatch?.[1]) {
    const n = Number.parseInt(regMatch[1], 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const chcpMatch = raw.match(/:\s*(\d+)\b/);
  if (chcpMatch?.[1]) {
    const n = Number.parseInt(chcpMatch[1], 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function resolveRegExePath(): string {
  const env = process.env.SystemRoot || process.env.windir;
  const root = env && /^[a-zA-Z]:\\[^<>:"|?*]+$/.test(env) ? env : 'C:\\Windows';
  return join(root, 'System32', 'reg.exe');
}

/**
 * Descobre a página de código OEM ativa do Windows uma única vez por execução
 * lendo `HKLM\SYSTEM\CurrentControlSet\Control\Nls\CodePage\OEMCP` (saída ASCII).
 * Em caso de falha, faz fallback explícito para CP437 com aviso no log.
 */
export function getActiveOemCodePage(opts?: {
  forceRefresh?: boolean;
  onWarning?: (message: string) => void;
}): number {
  if (!opts?.forceRefresh && cachedOemCodePage !== null) {
    return cachedOemCodePage;
  }

  const warn = opts?.onWarning ?? ((msg: string) => console.warn('[console-encoding]', msg));

  if (process.platform === 'win32') {
    const regPath = resolveRegExePath();
    if (existsSync(regPath)) {
      try {
        const out = execFileSync(
          regPath,
          ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage', '/v', 'OEMCP'],
          { encoding: 'ascii', timeout: 2000, windowsHide: true, shell: false }
        );
        const parsed = parseOemCodePageOutput(out);
        if (parsed !== null) {
          cachedOemCodePage = parsed;
          return parsed;
        }
      } catch {
        // Fallback tratado abaixo
      }
    }
  }

  warn('Não foi possível detectar OEMCP no Registro; usando fallback CP437.');
  cachedOemCodePage = 437;
  return 437;
}

/** Utilitário exclusivo para testes unitários limparem ou fixarem o cache da página OEM. */
export function setCachedOemCodePageForTest(codePage: number | null): void {
  cachedOemCodePage = codePage;
}

/** Detecta saída UTF-16LE (como a gerada pelo `sfc.exe` quando redirecionado). */
function looksLikeUtf16Le(buf: Buffer): boolean {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return true;
  if (buf.length < 4) return false;
  const sampleLen = Math.min(buf.length, 256);
  let oddZeros = 0;
  let pairs = 0;
  for (let i = 0; i + 1 < sampleLen; i += 2) {
    pairs += 1;
    if (buf[i + 1] === 0x00) oddZeros += 1;
  }
  return pairs >= 2 && oddZeros / pairs >= 0.4;
}

/**
 * Decodifica saída de binário de console do Windows conforme a página de código OEM ativa
 * (ou a página informada explicitamente).
 *
 * - Usa tabelas próprias para CP437, CP850 e CP852.
 * - Usa `TextDecoder` nativo para páginas suportadas (866, 1252, 65001, etc.).
 * - Página desconhecida cai explicitamente para CP437 com aviso no log (nunca UTF-8 silencioso).
 */
export function decodeOemConsoleBuffer(
  buf: Buffer,
  codePage?: number,
  onWarning?: (message: string) => void
): string {
  if (buf.length === 0) return '';

  // Utilitários como sfc.exe gravam UTF-16LE quando redirecionados
  if (looksLikeUtf16Le(buf)) {
    const start = buf[0] === 0xff && buf[1] === 0xfe ? 2 : 0;
    return buf.subarray(start).toString('utf16le');
  }

  const cp = codePage ?? getActiveOemCodePage({ onWarning });

  if (cp === 850) return decodeCp850(buf);
  if (cp === 437) return decodeCp437(buf);
  if (cp === 852) return decodeCp852(buf);

  const label = TEXT_DECODER_LABELS[cp];
  if (label) {
    try {
      return new TextDecoder(label, { fatal: false }).decode(buf);
    } catch {
      // Cai no fallback CP437 com aviso abaixo
    }
  }

  const warn = onWarning ?? ((msg: string) => console.warn('[console-encoding]', msg));
  warn(`Página de código OEM desconhecida (${cp}); usando fallback CP437.`);
  return decodeCp437(buf);
}

/**
 * Sanitiza texto de saída/erro de binários de console antes de exibir ao usuário:
 * remove caracteres de controle (exceto quebra de linha e tabulação), normaliza CRLF
 * e limita o tamanho máximo.
 */
export function sanitizeConsoleOutput(raw: string, maxLength = 400): string {
  if (!raw) return '';
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    // Remove NUL e controles C0/C1 (preservando \t = 0x09 e \n = 0x0A)
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, '')
    .trim();
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

/**
 * Filtra leituras de zona térmica ACPI fora da faixa fisicamente plausível para placa-mãe/PC (20 °C a 110 °C).
 */
export function sanitizeThermalZoneC(tempC: number | null | undefined): number | null {
  if (tempC === null || tempC === undefined || !Number.isFinite(tempC)) return null;
  if (tempC < 20 || tempC > 110) return null;
  return tempC;
}
