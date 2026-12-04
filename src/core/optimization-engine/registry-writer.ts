import { runBinary } from '@core/security/exec';
import type { RegistryData, RegistryHive } from '@shared/types/optimization';

export interface RegistryWriteResult {
  ok: boolean;
  error?: string;
}

export interface RegistryWriter {
  write(
    hive: RegistryHive,
    key: string,
    valueName: string,
    valueType: 'REG_DWORD' | 'REG_SZ',
    value: RegistryData
  ): Promise<RegistryWriteResult>;
  deleteValue(hive: RegistryHive, key: string, valueName: string): Promise<RegistryWriteResult>;
}

const VALID_KEY_PATTERN = /^[A-Za-z0-9 _\\.\-{}()]+$/;
// Permite ':' e '\' para suportar caminhos de executáveis em DirectX\UserGpuPreferences
const VALID_NAME_PATTERN = /^[A-Za-z0-9 _\\:.\-{}()]+$/;

/**
 * Escritor controlado de Registro do Windows via `reg.exe add` e `reg.exe delete`.
 * - Nunca usa `shell: true`.
 * - Valida estritamente hive, caminho, nome e tipo.
 * - Só é invocado pelo OptimizationEngine após a criação obrigatória de snapshot.
 */
export class WindowsRegistryWriter implements RegistryWriter {
  async write(
    hive: RegistryHive,
    key: string,
    valueName: string,
    valueType: 'REG_DWORD' | 'REG_SZ',
    value: RegistryData
  ): Promise<RegistryWriteResult> {
    if (!VALID_KEY_PATTERN.test(key) || !VALID_NAME_PATTERN.test(valueName)) {
      return { ok: false, error: 'Caminho ou nome de valor do Registro inválido.' };
    }
    if (valueType === 'REG_DWORD' && (typeof value !== 'number' || !Number.isInteger(value) || value < 0)) {
      return { ok: false, error: 'Valor REG_DWORD inválido.' };
    }

    const fullPath = `${hive}\\${key}`;
    try {
      const res = await runBinary(
        'reg',
        ['add', fullPath, '/v', valueName, '/t', valueType, '/d', String(value), '/f'],
        { timeoutMs: 8000 }
      );
      if (res.exitCode !== 0) {
        return { ok: false, error: res.stderr.trim() || `reg.exe retornou código ${res.exitCode}` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async deleteValue(hive: RegistryHive, key: string, valueName: string): Promise<RegistryWriteResult> {
    if (!VALID_KEY_PATTERN.test(key) || !VALID_NAME_PATTERN.test(valueName)) {
      return { ok: false, error: 'Caminho ou nome de valor do Registro inválido.' };
    }
    const fullPath = `${hive}\\${key}`;
    try {
      const res = await runBinary('reg', ['delete', fullPath, '/v', valueName, '/f'], { timeoutMs: 8000 });
      // exitCode 1 quando o valor já não existe é considerado ok na reversão
      if (res.exitCode !== 0 && !/unable to find|não pôde localizar|nao foi possivel localizar/i.test(res.stderr)) {
        return { ok: false, error: res.stderr.trim() || `reg.exe delete retornou código ${res.exitCode}` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}
