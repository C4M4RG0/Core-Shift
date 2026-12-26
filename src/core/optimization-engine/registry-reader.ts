import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { isElevationRequiredError } from '@core/security/elevation-error';
import { runBinary, type AllowedBinary, type ExecOptions, type ExecResult } from '@core/security/exec';
import type { RegistryData, RegistryHive, RegistryReadResult, RegistryValueType } from '@shared/types/optimization';

export interface RegistryReader {
  read(hive: RegistryHive, key: string, valueName: string): Promise<RegistryReadResult>;
}

export type RegistryQueryRunner = (
  binary: AllowedBinary,
  args: readonly string[],
  options?: ExecOptions
) => Promise<ExecResult>;

export type LanguageIndependentProbeResult =
  | { status: 'not-found' }
  | { status: 'access-denied' }
  | { status: 'exists' }
  | { status: 'unknown'; detail?: string };

export type LanguageIndependentRegistryProbe = (
  hive: RegistryHive,
  key: string,
  valueName: string
) => Promise<LanguageIndependentProbeResult>;

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RX = /[\x00-\x1F\x7F]/;

/**
 * Regra unificada de validação de chave e nome de valor do Registro do Windows
 * (compartilhada entre leitor e escritor).
 * Aceita qualquer nome válido no Windows (incluindo apóstrofo, `&`, acentos, `:` e `\` em caminhos de executáveis),
 * bloqueando apenas caracteres de controle, caminhos vazios ou malformados. Nunca usa `shell: true`.
 */
export function isValidRegistryKey(key: string): boolean {
  if (!key || key.length > 1024) return false;
  if (CONTROL_CHARS_RX.test(key)) return false;
  if (key.startsWith('\\') || key.endsWith('\\') || key.includes('\\\\')) return false;
  return true;
}

export function isValidRegistryValueName(valueName: string): boolean {
  if (valueName === '') return true;
  if (valueName.length > 16383) return false;
  if (CONTROL_CHARS_RX.test(valueName)) return false;
  return true;
}

const ACCESS_DENIED_RX = /\b(?:acesso negado|access is denied|0x80070005)\b/i;

/**
 * Reconhece a mensagem real do `reg.exe` para chave/valor inexistente em:
 * - Português (`O sistema não pôde localizar...` e `não foi possível localizar...`),
 *   inclusive sem acento (`nao pode localizar`) ou com acentos mal decodificados de OEM/CP850 (`nÆo p“de localizar`).
 * - Inglês (`The system was unable to find the specified registry key or value`, `unable to find`, `cannot find`, `not found`).
 */
const NOT_FOUND_RX =
  /\bn[^\s]{1,3}o\s+(?:p[^\s]{1,3}de|foi\s+poss[^\s]{1,3}vel)\s+localizar\b|unable to find|cannot find|not found|the system was unable to find/i;

export function classifyRegQueryFailure(
  exitCode: number,
  stdout: string,
  stderr: string
): { kind: 'not-found' | 'access-denied' | 'unknown'; notFound: boolean; error?: string } {
  const combined = sanitizeConsoleOutput([stderr, stdout].filter(Boolean).join(' '), 500);
  if (
    exitCode === 5 ||
    exitCode === 740 ||
    isElevationRequiredError(exitCode, combined) ||
    ACCESS_DENIED_RX.test(combined)
  ) {
    return {
      kind: 'access-denied',
      notFound: false,
      error: 'Acesso negado ao consultar o Registro (exige privilégios de Administrador).'
    };
  }
  if (exitCode === 1 && (!combined || NOT_FOUND_RX.test(combined))) {
    return { kind: 'not-found', notFound: true };
  }
  return {
    kind: 'unknown',
    notFound: false,
    error: combined || `reg.exe query retornou código ${exitCode}.`
  };
}

function escapePowerShellSingleQuoted(value: string): string {
  return value.replace(/'/g, "''");
}

function createDefaultLanguageIndependentProbe(
  runner: RegistryQueryRunner
): LanguageIndependentRegistryProbe {
  return async (hive, key, valueName): Promise<LanguageIndependentProbeResult> => {
    const rootExpr =
      hive === 'HKLM'
        ? '[Microsoft.Win32.Registry]::LocalMachine'
        : '[Microsoft.Win32.Registry]::CurrentUser';
    const safeKey = escapePowerShellSingleQuoted(key);
    const safeName = escapePowerShellSingleQuoted(valueName);

    // Consulta somente leitura via .NET Microsoft.Win32.Registry (independe do idioma do Windows)
    const psScript = [
      `$ErrorActionPreference = 'Stop'`,
      `try {`,
      `  $k = ${rootExpr}.OpenSubKey('${safeKey}', $false)`,
      `  if ($null -eq $k) { Write-Output 'NOT_FOUND'; exit 0 }`,
      `  try {`,
      `    $sentinel = New-Object System.Object`,
      `    $v = $k.GetValue('${safeName}', $sentinel, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)`,
      `    if ([object]::ReferenceEquals($v, $sentinel)) { Write-Output 'NOT_FOUND' } else { Write-Output 'EXISTS' }`,
      `  } finally { $k.Close() }`,
      `} catch [System.Security.SecurityException] { Write-Output 'ACCESS_DENIED' }`,
      `catch [System.UnauthorizedAccessException] { Write-Output 'ACCESS_DENIED' }`,
      `catch { Write-Output 'UNKNOWN' }`
    ].join('; ');

    try {
      const res = await runner(
        'powershell',
        ['-NoProfile', '-NonInteractive', '-Command', psScript],
        { timeoutMs: 5000 }
      );
      const token = res.stdout.trim().toUpperCase();
      if (token === 'NOT_FOUND') return { status: 'not-found' };
      if (token === 'ACCESS_DENIED') return { status: 'access-denied' };
      if (token === 'EXISTS') return { status: 'exists' };
      return { status: 'unknown', detail: sanitizeConsoleOutput(res.stderr || res.stdout, 200) };
    } catch (err) {
      return { status: 'unknown', detail: err instanceof Error ? err.message : String(err) };
    }
  };
}

/**
 * Leitor de Registro do Windows via `reg.exe query` (somente leitura).
 * Nunca modifica o registro. Diferencia acesso negado/erro de leitura de "valor não existe",
 * com segunda consulta somente leitura independente do idioma quando o texto não é reconhecido.
 */
export class WindowsRegistryReader implements RegistryReader {
  private readonly probe: LanguageIndependentRegistryProbe;

  constructor(
    private readonly runner: RegistryQueryRunner = runBinary,
    languageIndependentProbe?: LanguageIndependentRegistryProbe
  ) {
    this.probe = languageIndependentProbe ?? createDefaultLanguageIndependentProbe(runner);
  }

  async read(hive: RegistryHive, key: string, valueName: string): Promise<RegistryReadResult> {
    const isDefaultValue = valueName === '';
    if (!isValidRegistryKey(key) || !isValidRegistryValueName(valueName)) {
      return { exists: false, type: null, value: null, error: 'Caminho ou nome de valor inválido' };
    }

    const fullPath = `${hive}\\${key}`;
    try {
      const queryArgs = isDefaultValue ? ['query', fullPath, '/ve'] : ['query', fullPath, '/v', valueName];
      const res = await this.runner('reg', queryArgs, { timeoutMs: 5000, encoding: 'oem' });
      if (res.exitCode !== 0) {
        const failure = classifyRegQueryFailure(res.exitCode, res.stdout, res.stderr);
        if (failure.kind === 'not-found') {
          return { exists: false, type: null, value: null };
        }
        if (failure.kind === 'access-denied') {
          return { exists: false, type: null, value: null, error: failure.error };
        }

        // Código 1 com mensagem não reconhecida (outro idioma do Windows):
        // faz segunda consulta somente leitura independente do idioma para separar ausente, acesso negado e falha.
        if (res.exitCode === 1) {
          const probeRes = await this.probe(hive, key, valueName);
          if (probeRes.status === 'not-found') {
            return { exists: false, type: null, value: null };
          }
          if (probeRes.status === 'access-denied') {
            return {
              exists: false,
              type: null,
              value: null,
              error: 'Acesso negado ao consultar o Registro (exige privilégios de Administrador).'
            };
          }
        }

        return {
          exists: false,
          type: null,
          value: null,
          error: failure.error || 'Não foi possível confirmar a leitura do Registro.'
        };
      }
      return parseRegQueryOutput(res.stdout, valueName);
    } catch (err) {
      return {
        exists: false,
        type: null,
        value: null,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }
}

export function parseRegQueryOutput(stdout: string, expectedName: string): RegistryReadResult {
  const lines = stdout.split(/\r?\n/);
  const isDefault = expectedName === '';
  // Para o valor padrão (''), reconhece a estrutura "(rótulo_localizado)    REG_<TIPO>    <valor>"
  // sem depender de lista de traduções (funciona em pt-BR, en-US, es-ES, de-DE, etc.).
  const pattern = isDefault
    ? /^\s+\([^)]+\)\s+(REG_[A-Z_]+)(?:\s+(.*))?$/i
    : new RegExp(`^\\s+${expectedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(REG_[A-Z_]+)(?:\\s+(.*))?$`, 'i');

  for (const line of lines) {
    const match = line.match(pattern);
    if (!match) continue;
    const rawType = (match[1] ?? '').toUpperCase() as RegistryValueType;
    const rawVal = (match[2] ?? '').trim();

    // Quando a chave existe mas o valor padrão não tem dados definidos, o reg.exe escreve
    // um marcador traduzido entre parênteses como "(valor não definido)" ou "(value not set)".
    if (isDefault && rawType === 'REG_SZ' && /^\([^)]+\)$/.test(rawVal)) {
      return { exists: false, type: null, value: null };
    }

    if (rawType === 'REG_DWORD' || rawType === 'REG_QWORD') {
      const num = rawVal.startsWith('0x') || rawVal.startsWith('0X')
        ? Number.parseInt(rawVal.slice(2), 16)
        : Number.parseInt(rawVal, 10);
      return {
        exists: true,
        type: rawType,
        value: Number.isFinite(num) ? num : null
      };
    }
    return {
      exists: true,
      type: rawType,
      value: rawVal
    };
  }

  return { exists: false, type: null, value: null };
}

export function valuesMatch(observed: RegistryReadResult, target: RegistryData): boolean {
  if (!observed.exists || observed.value === null) return false;
  if (typeof target === 'number') {
    return typeof observed.value === 'number' && observed.value === target;
  }
  return String(observed.value) === target;
}
