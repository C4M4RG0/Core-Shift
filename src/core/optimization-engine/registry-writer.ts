import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { runBinary } from '@core/security/exec';
import { parseRegQueryOutput } from '@core/optimization-engine/registry-reader';
import type { RegistryData, RegistryHive, RegistryValueType } from '@shared/types/optimization';

export type SupportedRegistryWriteType = 'REG_DWORD' | 'REG_SZ' | 'REG_EXPAND_SZ';

export const SUPPORTED_REGISTRY_WRITE_TYPES = new Set<RegistryValueType>([
  'REG_DWORD',
  'REG_SZ',
  'REG_EXPAND_SZ'
]);

export interface RegistryWriteResult {
  ok: boolean;
  error?: string;
}

export interface RegistryWriter {
  write(
    hive: RegistryHive,
    key: string,
    valueName: string,
    valueType: SupportedRegistryWriteType,
    value: RegistryData
  ): Promise<RegistryWriteResult>;
  deleteValue(hive: RegistryHive, key: string, valueName: string): Promise<RegistryWriteResult>;
  deleteKey?(hive: RegistryHive, key: string): Promise<RegistryWriteResult>;
}

const VALID_KEY_PATTERN = /^[A-Za-z0-9 _\\.\-{}()]+$/;
// Permite ':' e '\' para suportar caminhos de executáveis em DirectX\UserGpuPreferences
const VALID_NAME_PATTERN = /^[A-Za-z0-9 _\\:.\-{}()]+$/;

/**
 * Escritor controlado de Registro do Windows via `reg.exe add` e `reg.exe delete`.
 * - Nunca usa `shell: true`.
 * - Valida estritamente hive, caminho, nome e tipo.
 * - Só é invocado pelo OptimizationEngine após a criação obrigatória de snapshot.
 * - Verifica existência previamente via `reg query` (código de saída), sem depender de mensagens traduzidas.
 */
export class WindowsRegistryWriter implements RegistryWriter {
  async write(
    hive: RegistryHive,
    key: string,
    valueName: string,
    valueType: SupportedRegistryWriteType,
    value: RegistryData
  ): Promise<RegistryWriteResult> {
    const isDefaultValue = valueName === '';
    if (!VALID_KEY_PATTERN.test(key) || (!isDefaultValue && !VALID_NAME_PATTERN.test(valueName))) {
      return { ok: false, error: 'Caminho ou nome de valor do Registro inválido.' };
    }
    if (valueType === 'REG_DWORD' && (typeof value !== 'number' || !Number.isInteger(value) || value < 0)) {
      return { ok: false, error: 'Valor REG_DWORD inválido.' };
    }

    const fullPath = `${hive}\\${key}`;
    try {
      const args = isDefaultValue
        ? ['add', fullPath, '/ve', '/t', valueType, '/d', String(value), '/f']
        : ['add', fullPath, '/v', valueName, '/t', valueType, '/d', String(value), '/f'];
      const res = await runBinary('reg', args, { timeoutMs: 8000, encoding: 'oem' });
      if (res.exitCode !== 0) {
        return {
          ok: false,
          error: sanitizeConsoleOutput(res.stderr) || `reg.exe retornou código ${res.exitCode}`
        };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async deleteValue(hive: RegistryHive, key: string, valueName: string): Promise<RegistryWriteResult> {
    const isDefaultValue = valueName === '';
    if (!VALID_KEY_PATTERN.test(key) || (!isDefaultValue && !VALID_NAME_PATTERN.test(valueName))) {
      return { ok: false, error: 'Caminho ou nome de valor do Registro inválido.' };
    }
    const fullPath = `${hive}\\${key}`;
    try {
      // Consulta prévia por código de saída (independente do idioma do Windows)
      const queryArgs = isDefaultValue
        ? ['query', fullPath, '/ve']
        : ['query', fullPath, '/v', valueName];
      const existing = await runBinary('reg', queryArgs, { timeoutMs: 5000, encoding: 'oem' });
      if (existing.exitCode !== 0) {
        return { ok: true };
      }
      if (isDefaultValue && !parseRegQueryOutput(existing.stdout, '').exists) {
        return { ok: true };
      }

      const args = isDefaultValue
        ? ['delete', fullPath, '/ve', '/f']
        : ['delete', fullPath, '/v', valueName, '/f'];
      const res = await runBinary('reg', args, { timeoutMs: 8000, encoding: 'oem' });
      if (res.exitCode !== 0) {
        return {
          ok: false,
          error: sanitizeConsoleOutput(res.stderr) || `reg.exe delete retornou código ${res.exitCode}`
        };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async deleteKey(hive: RegistryHive, key: string): Promise<RegistryWriteResult> {
    const segments = key.split('\\').filter(Boolean);
    if (!VALID_KEY_PATTERN.test(key) || segments.length < 4) {
      return { ok: false, error: 'Chave do Registro não elegível para exclusão.' };
    }
    const fullPath = `${hive}\\${key}`;
    try {
      // Consulta prévia por código de saída: se a chave já não existe, a reversão é considerada concluída
      const existing = await runBinary('reg', ['query', fullPath], { timeoutMs: 5000, encoding: 'oem' });
      if (existing.exitCode !== 0) {
        return { ok: true };
      }

      const res = await runBinary('reg', ['delete', fullPath, '/f'], { timeoutMs: 8000, encoding: 'oem' });
      if (res.exitCode !== 0) {
        return {
          ok: false,
          error: sanitizeConsoleOutput(res.stderr) || `reg.exe delete key retornou código ${res.exitCode}`
        };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}
