import { runBinary } from '@core/security/exec';
import type { RegistryData, RegistryHive, RegistryReadResult, RegistryValueType } from '@shared/types/optimization';

export interface RegistryReader {
  read(hive: RegistryHive, key: string, valueName: string): Promise<RegistryReadResult>;
}

const VALID_KEY_PATTERN = /^[A-Za-z0-9 _\\.\-{}()]+$/;
const VALID_NAME_PATTERN = /^[A-Za-z0-9 _.\-{}()]+$/;

/**
 * Leitor de Registro do Windows via `reg.exe query` (somente leitura).
 * Nunca modifica o registro.
 */
export class WindowsRegistryReader implements RegistryReader {
  async read(hive: RegistryHive, key: string, valueName: string): Promise<RegistryReadResult> {
    const isDefaultValue = valueName === '';
    if (!VALID_KEY_PATTERN.test(key) || (!isDefaultValue && !VALID_NAME_PATTERN.test(valueName))) {
      return { exists: false, type: null, value: null, error: 'Caminho ou nome de valor inválido' };
    }

    const fullPath = `${hive}\\${key}`;
    try {
      const queryArgs = isDefaultValue ? ['query', fullPath, '/ve'] : ['query', fullPath, '/v', valueName];
      const res = await runBinary('reg', queryArgs, { timeoutMs: 5000, encoding: 'oem' });
      if (res.exitCode !== 0) {
        // exitCode 1 no reg.exe normalmente indica chave ou valor inexistente
        return { exists: false, type: null, value: null };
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
