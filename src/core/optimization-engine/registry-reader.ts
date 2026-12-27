import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { isElevationRequiredError } from '@core/security/elevation-error';
import { runBinary, type AllowedBinary, type ExecOptions, type ExecResult } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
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
  /** Tipo e dados só vêm preenchidos quando puderam ser lidos com segurança. */
  | { status: 'exists'; data?: { type: RegistryValueType; value: RegistryData } }
  | { status: 'unknown'; detail?: string };

export type LanguageIndependentRegistryProbe = (
  hive: RegistryHive,
  key: string,
  /** `null` verifica apenas a existência da chave. */
  valueName: string | null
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

const ACCESS_DENIED_MESSAGE = 'Acesso negado ao consultar o Registro (exige privilégios de Administrador).';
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
      error: ACCESS_DENIED_MESSAGE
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

/** Aceita apenas os tipos que o leitor representa sem perda; qualquer outro fica sem dados. */
function parseProbeData(type: unknown, value: unknown): { type: RegistryValueType; value: RegistryData } | undefined {
  if ((type === 'REG_SZ' || type === 'REG_EXPAND_SZ') && typeof value === 'string') return { type, value };
  if ((type === 'REG_DWORD' || type === 'REG_QWORD') && Number.isSafeInteger(value) && (value as number) >= 0) {
    return { type, value: value as number };
  }
  return undefined;
}

/**
 * Segunda consulta somente leitura, usada quando o texto do `reg.exe` não é reconhecido.
 * Raiz, chave e nome vão como dados para um script fixo; nunca são montados como código.
 */
export function createLanguageIndependentProbe(runner: RegistryQueryRunner): LanguageIndependentRegistryProbe {
  return async (hive, key, valueName) => {
    try {
      const { status, type, value } = await runScriptJson<{ status: string; type?: unknown; value?: unknown }>(
        'registry-probe',
        { Hive: hive, Key: key, Name: valueName ?? '', KeyOnly: valueName === null },
        10_000,
        runner
      );
      if (status === 'NOT_FOUND') return { status: 'not-found' };
      if (status === 'ACCESS_DENIED') return { status: 'access-denied' };
      if (status === 'EXISTS') {
        const data = parseProbeData(type, value);
        return data ? { status: 'exists', data } : { status: 'exists' };
      }
      return { status: 'unknown' };
    } catch (err) {
      return { status: 'unknown', detail: err instanceof Error ? err.message : String(err) };
    }
  };
}

/**
 * Decide se uma consulta do `reg.exe` que falhou significa "não existe".
 * Retorna `null` somente com a ausência confirmada; em qualquer dúvida, devolve o erro.
 */
export async function explainRegQueryFailure(
  res: ExecResult,
  probe: () => Promise<LanguageIndependentProbeResult>
): Promise<string | null> {
  const failure = classifyRegQueryFailure(res.exitCode, res.stdout, res.stderr);
  if (failure.kind === 'not-found') return null;
  const unconfirmed = failure.error || 'Não foi possível confirmar a leitura do Registro.';
  // Só o código 1 pode ser "não existe" em um idioma não reconhecido
  if (failure.kind === 'access-denied' || res.exitCode !== 1) return unconfirmed;
  const { status } = await probe();
  if (status === 'not-found') return null;
  if (status === 'access-denied') return ACCESS_DENIED_MESSAGE;
  return unconfirmed;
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
    this.probe = languageIndependentProbe ?? createLanguageIndependentProbe(runner);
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
        const error = await explainRegQueryFailure(res, () => this.probe(hive, key, valueName));
        return { exists: false, type: null, value: null, ...(error === null ? {} : { error }) };
      }
      return matchRegQueryOutput(res.stdout, valueName) ?? (await this.readThroughProbe(hive, key, valueName));
    } catch (err) {
      return {
        exists: false,
        type: null,
        value: null,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  /**
   * Código 0 sem linha reconhecida (ex.: caminho fora da página de código do console, exibido como `??`).
   * Só responde "não existe" quando a consulta independente confirma a ausência.
   */
  private async readThroughProbe(hive: RegistryHive, key: string, valueName: string): Promise<RegistryReadResult> {
    const probed = await this.probe(hive, key, valueName);
    if (probed.status === 'not-found') return { exists: false, type: null, value: null };
    if (probed.status === 'exists' && probed.data) return { exists: true, ...probed.data };
    const error =
      probed.status === 'access-denied'
        ? ACCESS_DENIED_MESSAGE
        : probed.status === 'exists'
          ? 'O valor existe no Registro, mas não pôde ser lido com segurança.'
          : 'Não foi possível confirmar a leitura do Registro.';
    return { exists: false, type: null, value: null, error };
  }
}

export function parseRegQueryOutput(stdout: string, expectedName: string): RegistryReadResult {
  return matchRegQueryOutput(stdout, expectedName) ?? { exists: false, type: null, value: null };
}

/** `null` = nenhuma linha reconhecida, o que não prova que o valor não existe. */
export function matchRegQueryOutput(stdout: string, expectedName: string): RegistryReadResult | null {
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

  return null;
}

export function valuesMatch(observed: RegistryReadResult, target: RegistryData): boolean {
  if (!observed.exists || observed.value === null) return false;
  if (typeof target === 'number') {
    return typeof observed.value === 'number' && observed.value === target;
  }
  return String(observed.value) === target;
}
