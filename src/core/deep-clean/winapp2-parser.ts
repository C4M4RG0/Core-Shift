import { createHash } from 'node:crypto';
import path from 'node:path';
import type { DeepCleanRule } from '@shared/types/deep-clean';
import { expandAuthorizedPath, getDefaultPathEnv, isForbiddenRootPath, type PathEnvMap } from './path-expander';

const MAX_INI_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_RULES = 1000;

const ALLOWED_WINAPP2_VARS = new Set([
  'TEMP',
  'LOCALAPPDATA',
  'APPDATA',
  'LOCALLOW',
  'LOCALLLOWAPPDATA',
  'LOCALLOWAPPDATA',
  'PROGRAMDATA',
  'USERPROFILE',
  'SYSTEMROOT',
  'WINDIR'
]);

export interface Winapp2RejectedEntry {
  section: string;
  reason: string;
}

export interface Winapp2ParseResult {
  sha256: string;
  sourceLabel: string;
  acceptedRules: DeepCleanRule[];
  rejectedEntries: Winapp2RejectedEntry[];
}

function normalizeWinapp2Var(rawPath: string): string {
  return rawPath
    .replace(/%LocalLowAppData%/gi, '%LOCALLOW%')
    .replace(/%CommonAppData%/gi, '%ProgramData%')
    .replace(/%WinDir%/gi, '%SystemRoot%');
}

function hasUnknownVariables(rawPath: string): boolean {
  const matches = rawPath.matchAll(/%([A-Za-z0-9_]+)%/g);
  for (const m of matches) {
    const v = (m[1] ?? '').toUpperCase();
    if (!ALLOWED_WINAPP2_VARS.has(v)) return true;
  }
  return false;
}

function isTooBroadRoot(normalizedTemplate: string): boolean {
  const clean = normalizedTemplate.replace(/\\+$/, '').trim().toUpperCase();
  // Bloqueia limpeza na raiz direta de %USERPROFILE%, %LOCALAPPDATA%, %APPDATA%, %ProgramData%, %SystemRoot%
  return (
    clean === '%USERPROFILE%' ||
    clean === '%LOCALAPPDATA%' ||
    clean === '%APPDATA%' ||
    clean === '%LOCALLOW%' ||
    clean === '%PROGRAMDATA%' ||
    clean === '%SYSTEMROOT%'
  );
}

/**
 * Parser declarativo estrito para subconjunto seguro do formato Winapp2.ini (CC-BY-SA-4.0).
 *
 * Permitido: DetectFileN, FileKeyN (<Path>|<Patterns>[|RECURSE|REMOVESELF]), ExcludeKeyN (FILE|PATH), Warning.
 * Bloqueado: RegKey, ScriptKey, SpecialKey, variáveis desconhecidas, path traversal, raízes críticas ou amplas.
 */
export function parseWinapp2Subset(
  rawIni: string,
  sourceLabel = 'winapp2-externo.ini',
  env: PathEnvMap = getDefaultPathEnv()
): Winapp2ParseResult {
  if (Buffer.byteLength(rawIni, 'utf8') > MAX_INI_BYTES) {
    throw new Error('Arquivo de catálogo externo excede o limite de 5 MB.');
  }

  const sha256 = createHash('sha256').update(rawIni, 'utf8').digest('hex');
  const lines = rawIni.split(/\r?\n/);

  interface RawSection {
    name: string;
    warning: string | null;
    detectFiles: string[];
    fileKeys: string[];
    excludeKeys: string[];
    hasForbiddenDirective: string | null;
  }

  const sections: RawSection[] = [];
  let current: RawSection | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;

    if (line.startsWith('[') && line.endsWith(']')) {
      const name = line.slice(1, -1).trim();
      if (!name) continue;
      current = {
        name,
        warning: null,
        detectFiles: [],
        fileKeys: [],
        excludeKeys: [],
        hasForbiddenDirective: null
      };
      sections.push(current);
      continue;
    }

    if (!current) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    const upperKey = key.toUpperCase();

    if (/^REGKEY\d*$/i.test(upperKey) || /^SCRIPTKEY\d*$/i.test(upperKey) || /^SPECIALKEY\d*$/i.test(upperKey)) {
      current.hasForbiddenDirective = `Diretiva não permitida (${key})`;
      continue;
    }

    if (/^DETECTFILE\d*$/i.test(upperKey)) {
      current.detectFiles.push(val);
    } else if (/^FILEKEY\d*$/i.test(upperKey)) {
      current.fileKeys.push(val);
    } else if (/^EXCLUDEKEY\d*$/i.test(upperKey)) {
      current.excludeKeys.push(val);
    } else if (upperKey === 'WARNING') {
      current.warning = val;
    }
  }

  const acceptedRules: DeepCleanRule[] = [];
  const rejectedEntries: Winapp2RejectedEntry[] = [];

  for (const sec of sections) {
    if (acceptedRules.length >= MAX_RULES) {
      rejectedEntries.push({ section: sec.name, reason: `Limite máximo de ${MAX_RULES} regras atingido.` });
      continue;
    }

    if (sec.hasForbiddenDirective) {
      rejectedEntries.push({ section: sec.name, reason: sec.hasForbiddenDirective });
      continue;
    }

    if (sec.fileKeys.length === 0) {
      rejectedEntries.push({ section: sec.name, reason: 'Nenhum FileKey válido encontrado.' });
      continue;
    }

    const detectConditions: string[] = [];
    let invalidReason: string | null = null;

    for (const df of sec.detectFiles) {
      const norm = normalizeWinapp2Var(df);
      if (hasUnknownVariables(norm) || norm.includes('..') || norm.includes('\0')) {
        invalidReason = `DetectFile com variável desconhecida ou caminho inválido: ${df}`;
        break;
      }
      detectConditions.push(norm);
    }

    if (invalidReason) {
      rejectedEntries.push({ section: sec.name, reason: invalidReason });
      continue;
    }

    interface ParsedFileKey {
      rawRoot: string;
      expandedRoot: string;
      patterns: string[];
      maxDepth: number;
    }

    const parsedKeys: ParsedFileKey[] = [];

    for (const fk of sec.fileKeys) {
      const parts = fk.split('|').map((p) => p.trim());
      if (parts.length < 2) {
        invalidReason = `FileKey malformado: ${fk}`;
        break;
      }

      const rawRoot = normalizeWinapp2Var(parts[0]!);
      if (hasUnknownVariables(rawRoot) || rawRoot.includes('..') || rawRoot.includes('\0') || rawRoot.includes('*')) {
        invalidReason = `Raiz FileKey inválida ou com wildcard/variável não autorizada: ${parts[0]}`;
        break;
      }

      if (isTooBroadRoot(rawRoot)) {
        invalidReason = `Raiz FileKey ampla demais (exige subpasta específica): ${parts[0]}`;
        break;
      }

      const expanded = expandAuthorizedPath(rawRoot, env);
      if (!expanded || isForbiddenRootPath(expanded)) {
        invalidReason = `Raiz FileKey bloqueada pela política de segurança: ${parts[0]}`;
        break;
      }

      const flags = parts.slice(2).map((f) => f.toUpperCase());
      for (const fl of flags) {
        if (fl && fl !== 'RECURSE' && fl !== 'REMOVESELF') {
          invalidReason = `Modificador FileKey não suportado: ${fl}`;
          break;
        }
      }
      if (invalidReason) break;

      const keyMaxDepth = flags.includes('RECURSE') || flags.includes('REMOVESELF') ? 8 : 1;
      const keyPatterns: string[] = [];

      const patterns = parts[1]!.split(';').map((p) => p.trim()).filter(Boolean);
      for (const pat of patterns) {
        if (pat.includes('..') || pat.includes('/') || pat.includes('\\')) {
          invalidReason = `Padrão de arquivo inválido: ${pat}`;
          break;
        }
        const normalizedPat = pat === '*.*' ? '**' : pat;
        if (!keyPatterns.includes(normalizedPat)) keyPatterns.push(normalizedPat);
      }
      if (invalidReason) break;

      parsedKeys.push({
        rawRoot,
        expandedRoot: path.resolve(expanded).replace(/[\\/]+$/, ''),
        patterns: keyPatterns,
        maxDepth: keyMaxDepth
      });
    }

    if (invalidReason) {
      rejectedEntries.push({ section: sec.name, reason: invalidReason });
      continue;
    }

    // Interpreta ExcludeKey estritamente: se qualquer exclusão não puder ser interpretada, rejeita a seção.
    // Diferença oficial no Winapp2:
    // - `PATH|<pasta>|<padrões?>`: aplica-se recursivamente à pasta e a todas as subpastas (inclusive se estiver ACIMA da raiz do FileKey).
    // - `FILE|<pasta>|<padrões?>`: aplica-se diretamente aos arquivos em `<pasta>` (ou caminho específico com subpasta).
    interface ParsedExclude {
      kind: 'FILE' | 'PATH';
      expandedBase: string;
      patterns: string[];
    }
    const parsedExcludes: ParsedExclude[] = [];

    for (const ek of sec.excludeKeys) {
      const parts = ek.split('|').map((p) => p.trim());
      const kind = (parts[0] ?? '').toUpperCase();
      if (kind !== 'FILE' && kind !== 'PATH') {
        invalidReason = `ExcludeKey não suportado ou malformado: ${ek}`;
        break;
      }
      const rawExcludePath = parts[1] ? normalizeWinapp2Var(parts[1]) : '';
      if (!rawExcludePath || hasUnknownVariables(rawExcludePath) || rawExcludePath.includes('..') || rawExcludePath.includes('\0')) {
        invalidReason = `Caminho ExcludeKey inválido ou não interpretável: ${ek}`;
        break;
      }
      const expandedBase = expandAuthorizedPath(rawExcludePath, env);
      if (!expandedBase) {
        invalidReason = `Caminho ExcludeKey não pôde ser resolvido com segurança: ${ek}`;
        break;
      }
      const rawPatPart = parts[2]?.trim() || '';
      if (rawPatPart && (rawPatPart.includes('..') || rawPatPart.includes('\0'))) {
        invalidReason = `Padrão ExcludeKey inválido: ${ek}`;
        break;
      }
      const excludePatterns = rawPatPart
        ? rawPatPart
            .split(';')
            .map((p) => p.trim().replace(/\\/g, '/').replace(/^\/+/, ''))
            .filter(Boolean)
        : [];

      parsedExcludes.push({
        kind,
        expandedBase: path.resolve(expandedBase).replace(/[\\/]+$/, ''),
        patterns: excludePatterns
      });
    }

    if (invalidReason) {
      rejectedEntries.push({ section: sec.name, reason: invalidReason });
      continue;
    }

    const slug = sec.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);

    const isWildcardAll = (pat: string): boolean => pat === '*' || pat === '*.*' || pat === '**';

    // Emite uma regra isolada por FileKey para nunca misturar raízes, padrões ou recursão
    parsedKeys.forEach((pk, idx) => {
      const keyExcludes = new Set<string>();
      const rootLower = pk.expandedRoot.toLowerCase();

      for (const ex of parsedExcludes) {
        const exLower = ex.expandedBase.toLowerCase();
        const protectsAll = ex.patterns.length === 0 || ex.patterns.some(isWildcardAll);

        if (exLower === rootLower) {
          // 1. Exclusão na mesma pasta da raiz
          if (protectsAll) {
            keyExcludes.add('**');
          } else {
            for (const pat of ex.patterns) {
              keyExcludes.add(pat);
              if (ex.kind === 'PATH' && !pat.includes('/')) {
                keyExcludes.add(`**/${pat}`);
              }
            }
          }
        } else if (exLower.startsWith(`${rootLower}\\`)) {
          // 2. Exclusão em subpasta (ou arquivo) abaixo da raiz — separador `\` impede colisão `App` vs `App2`
          const rel = ex.expandedBase.slice(pk.expandedRoot.length + 1).replace(/\\/g, '/');
          if (protectsAll) {
            keyExcludes.add(rel);
            keyExcludes.add(`${rel}/**`);
          } else {
            for (const pat of ex.patterns) {
              keyExcludes.add(`${rel}/${pat}`);
              if (ex.kind === 'PATH' && !pat.includes('/')) {
                keyExcludes.add(`${rel}/**/${pat}`);
              }
            }
          }
        } else if (rootLower.startsWith(`${exLower}\\`)) {
          // 3. Exclusão em pasta ACIMA da raiz — separador `\` garante que `App` não alcança `App2`
          const relRootFromEx = pk.expandedRoot.slice(ex.expandedBase.length + 1).replace(/\\/g, '/');
          const relRootLower = relRootFromEx.toLowerCase();

          if (ex.kind === 'PATH') {
            if (protectsAll) {
              // Sem padrão (ou *.*): protege a raiz inteira -> nenhum candidato deve ser gerado
              keyExcludes.add('**');
            } else {
              for (const pat of ex.patterns) {
                const patLower = pat.toLowerCase();
                if (!pat.includes('/')) {
                  keyExcludes.add(pat);
                  keyExcludes.add(`**/${pat}`);
                } else if (patLower === relRootLower || patLower.startsWith(`${relRootLower}/`)) {
                  const remainder = pat.slice(relRootFromEx.length + 1);
                  keyExcludes.add(remainder || '**');
                }
              }
            }
          } else {
            // `FILE` acima da raiz: só alcança a raiz se o padrão apontar explicitamente para dentro de `relRootFromEx/`
            for (const pat of ex.patterns) {
              const patLower = pat.toLowerCase();
              if (patLower.startsWith(`${relRootLower}/`)) {
                const remainder = pat.slice(relRootFromEx.length + 1);
                if (remainder) keyExcludes.add(remainder);
              }
            }
          }
        }
        // 4. Fora da raiz (sem relação ancestral/descendente): ignorada com segurança
      }

      const suffix = parsedKeys.length > 1 ? `.fk${idx + 1}` : '';
      acceptedRules.push({
        id: `ext.winapp2.${slug || acceptedRules.length + 1}${suffix}`,
        name: `[Externo] ${sec.name.replace(/\*+$/, '').trim()}`,
        description: `Regra declarativa importada de ${sourceLabel}.`,
        category: 'external-catalog',
        origin: 'external-winapp2',
        license: 'CC-BY-SA-4.0 (catálogo externo)',
        version: sha256.slice(0, 12),
        validationState: 'experimental',
        detectConditions,
        compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
        allowedRoots: [pk.rawRoot],
        includePatterns: pk.patterns,
        excludePatterns: Array.from(keyExcludes),
        minAgeHours: 0,
        requiresAdmin: false,
        risk: sec.warning ? 'advanced' : 'moderate',
        sideEffects:
          sec.warning ||
          'Regra de catálogo externo: revise todos os candidatos na prévia antes de aprovar qualquer remoção.',
        recoveryMode: 'quarantine-supported',
        recoveryNote: 'Recomenda-se executar com Quarentena ativada para regras de catálogos externos.',
        maxDepth: pk.maxDepth
      });
    });
  }

  return {
    sha256,
    sourceLabel,
    acceptedRules,
    rejectedEntries
  };
}
