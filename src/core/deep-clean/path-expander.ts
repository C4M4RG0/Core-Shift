import path from 'node:path';

export interface PathEnvMap {
  TEMP?: string;
  LOCALAPPDATA?: string;
  APPDATA?: string;
  LOCALLOW?: string;
  SystemRoot?: string;
  ProgramData?: string;
  USERPROFILE?: string;
}

/**
 * Diretórios críticos do Windows e dados pessoais que NUNCA podem ser usados como raiz de limpeza.
 */
const FORBIDDEN_ROOT_PATTERNS: readonly RegExp[] = [
  /^[A-Za-z]:\\?$/i,
  /^[A-Za-z]:\\Windows\\System32(?:\\|$)/i,
  /^[A-Za-z]:\\Windows\\SysWOW64(?:\\|$)/i,
  /^[A-Za-z]:\\Windows\\WinSxS(?:\\|$)/i,
  /^[A-Za-z]:\\Windows\\Installer(?:\\|$)/i,
  /^[A-Za-z]:\\Windows\\System32\\DriverStore(?:\\|$)/i,
  /^[A-Za-z]:\\Users\\[^\\]+\\(?:Documents|Desktop|Pictures|Videos|Music|Downloads|Saved Games|\.ssh)(?:\\|$)/i
];

export function getDefaultPathEnv(): PathEnvMap {
  const userProfile = process.env.USERPROFILE || '';
  const localAppData = process.env.LOCALAPPDATA || (userProfile ? path.join(userProfile, 'AppData', 'Local') : '');
  const appData = process.env.APPDATA || (userProfile ? path.join(userProfile, 'AppData', 'Roaming') : '');
  const localLow = userProfile ? path.join(userProfile, 'AppData', 'LocalLow') : '';
  const temp = process.env.TEMP || (localAppData ? path.join(localAppData, 'Temp') : '');
  const sysRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  const programData = process.env.ProgramData || 'C:\\ProgramData';

  return {
    TEMP: temp,
    LOCALAPPDATA: localAppData,
    APPDATA: appData,
    LOCALLOW: localLow,
    SystemRoot: sysRoot,
    ProgramData: programData,
    USERPROFILE: userProfile
  };
}

/**
 * Expande apenas variáveis de ambiente autorizadas (lista fechada) e rejeita path traversal ou raízes proibidas.
 */
export function expandAuthorizedPath(template: string, env: PathEnvMap = getDefaultPathEnv()): string | null {
  if (!template || template.includes('\0')) return null;

  let unresolved = false;
  const expanded = template.replace(/%([A-Za-z0-9_]+)%/g, (_m, varName: string) => {
    const upper = varName.toUpperCase();
    const map: Record<string, string | undefined> = {
      TEMP: env.TEMP,
      LOCALAPPDATA: env.LOCALAPPDATA,
      APPDATA: env.APPDATA,
      LOCALLOW: env.LOCALLOW,
      SYSTEMROOT: env.SystemRoot,
      WINDIR: env.SystemRoot,
      PROGRAMDATA: env.ProgramData,
      USERPROFILE: env.USERPROFILE
    };
    const val = map[upper];
    if (!val) {
      unresolved = true;
      return '';
    }
    return val;
  });

  if (unresolved || expanded.includes('..')) return null;
  const normalized = path.resolve(expanded);
  if (isForbiddenRootPath(normalized)) return null;
  return normalized;
}

export function isForbiddenRootPath(absPath: string): boolean {
  const clean = stripExtendedPrefix(path.resolve(absPath));
  return FORBIDDEN_ROOT_PATTERNS.some((rx) => rx.test(clean));
}

export function isPathInsideRoot(rootAbs: string, candidateAbs: string): boolean {
  const normRoot = stripExtendedPrefix(path.resolve(rootAbs)).toLowerCase();
  const normCand = stripExtendedPrefix(path.resolve(candidateAbs)).toLowerCase();
  return normCand === normRoot || normCand.startsWith(normRoot + path.sep);
}

/**
 * Converte caminhos longos (>240 caracteres) no Windows para o formato estendido `\\?\`
 * de forma segura, permitindo leitura sem falhar em MAX_PATH.
 */
export function toExtendedWindowsPath(absPath: string): string {
  if (process.platform !== 'win32') return absPath;
  if (absPath.startsWith('\\\\?\\')) return absPath;
  const resolved = path.resolve(absPath);
  if (resolved.length < 240) return resolved;
  if (resolved.startsWith('\\\\')) {
    return `\\\\?\\UNC\\${resolved.slice(2)}`;
  }
  return `\\\\?\\${resolved}`;
}

export function stripExtendedPrefix(p: string): string {
  if (p.startsWith('\\\\?\\UNC\\')) return `\\\\${p.slice(8)}`;
  if (p.startsWith('\\\\?\\')) return p.slice(4);
  return p;
}

/**
 * Converte padrões glob simples (`**`, `*`, `?`) em RegExp linear sem risco de backtracking exponencial.
 */
export function compileSimpleGlob(pattern: string): RegExp {
  const norm = pattern.replace(/\\/g, '/').trim();
  if (norm === '**' || norm === '*' || norm === '**/*') {
    return /^.+$/i;
  }
  let out = '^';
  let i = 0;
  while (i < norm.length) {
    const ch = norm[i]!;
    if (ch === '*' && norm[i + 1] === '*') {
      out += '.*';
      i += 2;
      if (norm[i] === '/') i += 1;
    } else if (ch === '*') {
      out += '[^/]*';
      i += 1;
    } else if (ch === '?') {
      out += '[^/]';
      i += 1;
    } else {
      out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
      i += 1;
    }
  }
  out += '$';
  return new RegExp(out, 'i');
}

export function matchesAnyGlob(relPosix: string, fileName: string, patterns: readonly string[]): boolean {
  if (patterns.length === 0) return false;
  for (const p of patterns) {
    const rx = compileSimpleGlob(p);
    // Padrões sem '/' (ex.: '*.dmp', 'thumbcache_*.db') casam tanto nome do arquivo quanto caminho relativo
    if (!p.includes('/') && !p.includes('\\')) {
      if (rx.test(fileName) || rx.test(relPosix)) return true;
    } else if (rx.test(relPosix)) {
      return true;
    }
  }
  return false;
}
