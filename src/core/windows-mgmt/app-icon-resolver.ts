import fs from 'node:fs';
import path from 'node:path';

export interface AppIconSource {
  kind: 'appx' | 'win32';
  installLocation: string | null;
  manifestLogoRelPath: string | null;
  displayIcon: string | null;
}

export type FileIconExtractor = (filePath: string) => Promise<Buffer | null>;

const MAX_ICON_BYTES = 256 * 1024;
const MAX_CACHE_ENTRIES = 250;

/**
 * Valida magic bytes de imagens permitidas (PNG, JPEG, ICO, WEBP) e limite de tamanho.
 */
export function detectValidatedImageMime(buf: Buffer): string | null {
  if (!buf || buf.length < 8 || buf.length > MAX_ICON_BYTES) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // ICO: 00 00 01 00
  if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) {
    return 'image/x-icon';
  }
  // WEBP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Limpa string de DisplayIcon do Registro Win32 (ex.: `"C:\App\app.exe",0` -> `C:\App\app.exe`).
 */
export function parseDisplayIconPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  if (!cleaned) return null;

  // Remove índice de recurso no final (ex.: ",0" ou ",-101")
  const commaIdx = cleaned.lastIndexOf(',');
  if (commaIdx > 0 && /^-?\d+$/.test(cleaned.slice(commaIdx + 1).trim())) {
    cleaned = cleaned.slice(0, commaIdx).trim();
  }

  // Remove aspas envolventes
  if ((cleaned.startsWith('"') && cleaned.endsWith('"')) || (cleaned.startsWith("'") && cleaned.endsWith("'"))) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  // Expande apenas variáveis conhecidas seguras (%SystemRoot%, %ProgramFiles%, %LocalAppData%)
  cleaned = cleaned
    .replace(/%SystemRoot%/gi, process.env.SystemRoot || 'C:\\Windows')
    .replace(/%ProgramFiles%/gi, process.env.ProgramFiles || 'C:\\Program Files')
    .replace(/%ProgramFiles\(x86\)%/gi, process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)')
    .replace(/%LocalAppData%/gi, process.env.LOCALAPPDATA || '');

  if (!/^[A-Za-z]:\\/.test(cleaned) || cleaned.includes('..') || cleaned.includes('\0')) {
    return null;
  }
  return cleaned;
}

function isPathInsideBase(baseDir: string, candidatePath: string): boolean {
  const normBase = path.resolve(baseDir).toLowerCase();
  const normCand = path.resolve(candidatePath).toLowerCase();
  return normCand === normBase || normCand.startsWith(normBase + path.sep);
}

/**
 * Resolvedor de ícones locais com cache LRU limitado, validação de formato/tamanho
 * e proteção contra path traversal. Nunca executa binários externos.
 */
export class AppIconResolver {
  private readonly cache = new Map<string, string | null>();

  constructor(private readonly extractFileIconPng?: FileIconExtractor) {}

  clearCache(): void {
    this.cache.clear();
  }

  private setCached(key: string, value: string | null): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
    this.cache.set(key, value);
  }

  async resolve(appId: string, source: AppIconSource): Promise<string | null> {
    if (this.cache.has(appId)) {
      const val = this.cache.get(appId) ?? null;
      this.setCached(appId, val);
      return val;
    }

    let dataUrl: string | null = null;
    try {
      if (source.kind === 'appx') {
        dataUrl = await this.resolveAppxLogo(source.installLocation, source.manifestLogoRelPath);
      } else {
        dataUrl = await this.resolveWin32Icon(source.displayIcon);
      }
    } catch {
      dataUrl = null;
    }

    this.setCached(appId, dataUrl);
    return dataUrl;
  }

  private async readImageAsDataUrl(filePath: string): Promise<string | null> {
    try {
      const stat = await fs.promises.stat(filePath);
      if (!stat.isFile() || stat.size === 0 || stat.size > MAX_ICON_BYTES) return null;
      const buf = await fs.promises.readFile(filePath);
      const mime = detectValidatedImageMime(buf);
      if (!mime) return null;
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }

  private async resolveAppxLogo(installLocation: string | null, relLogo: string | null): Promise<string | null> {
    if (!installLocation || !relLogo) return null;
    const baseDir = path.resolve(installLocation);
    const cleanedRel = relLogo.replace(/\//g, path.sep).replace(/^\\+/, '');
    const exactPath = path.resolve(baseDir, cleanedRel);
    if (!isPathInsideBase(baseDir, exactPath)) return null;

    const ext = path.extname(exactPath);
    const withoutExt = ext ? exactPath.slice(0, -ext.length) : exactPath;
    const candidates = [
      exactPath,
      `${withoutExt}.scale-200${ext || '.png'}`,
      `${withoutExt}.scale-150${ext || '.png'}`,
      `${withoutExt}.scale-125${ext || '.png'}`,
      `${withoutExt}.scale-100${ext || '.png'}`,
      `${withoutExt}.targetsize-48${ext || '.png'}`,
      `${withoutExt}.targetsize-32${ext || '.png'}`,
      `${withoutExt}.targetsize-48_altform-unplated${ext || '.png'}`
    ];

    for (const c of candidates) {
      if (!isPathInsideBase(baseDir, c)) continue;
      const url = await this.readImageAsDataUrl(c);
      if (url) return url;
    }
    return null;
  }

  private async resolveWin32Icon(rawDisplayIcon: string | null): Promise<string | null> {
    const filePath = parseDisplayIconPath(rawDisplayIcon);
    if (!filePath) return null;

    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.png' || ext === '.ico' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp') {
      return this.readImageAsDataUrl(filePath);
    }

    if ((ext === '.exe' || ext === '.dll') && this.extractFileIconPng) {
      if (!fs.existsSync(filePath)) return null;
      const pngBuf = await this.extractFileIconPng(filePath);
      if (!pngBuf) return null;
      const mime = detectValidatedImageMime(pngBuf);
      if (!mime) return null;
      return `data:${mime};base64,${pngBuf.toString('base64')}`;
    }

    return null;
  }
}
