import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { decodeOemConsoleBuffer } from '@core/security/console-encoding';

/**
 * Execução controlada de processos do sistema.
 *
 * Regras de segurança:
 *  - Somente binários desta lista podem ser executados, sempre por caminho absoluto
 *    dentro de %SystemRoot%\System32 (evita sequestro via PATH).
 *  - Nunca usa `shell: true` — argumentos são passados como vetor, sem interpretação.
 *  - Todo processo possui timeout e limite de saída.
 *  - Argumentos são validados (tipo, tamanho, ausência de NUL).
 */

export type AllowedBinary =
  | 'powershell'
  | 'reg'
  | 'powercfg'
  | 'taskkill'
  | 'sc'
  | 'ping'
  | 'ipconfig'
  | 'fsutil'
  | 'sfc'
  | 'dism'
  | 'chkdsk'
  | 'pnputil'
  | 'explorer'
  | 'icacls';

const SYSTEM_ROOT = (): string => {
  const env = process.env.SystemRoot || process.env.windir;
  // Aceita apenas caminhos locais simples como "C:\Windows".
  if (env && /^[a-zA-Z]:\\[^<>:"|?*]+$/.test(env)) return env;
  return 'C:\\Windows';
};

const RELATIVE_PATHS: Record<AllowedBinary, string[]> = {
  powershell: ['System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'],
  reg: ['System32', 'reg.exe'],
  powercfg: ['System32', 'powercfg.exe'],
  taskkill: ['System32', 'taskkill.exe'],
  sc: ['System32', 'sc.exe'],
  ping: ['System32', 'PING.EXE'],
  ipconfig: ['System32', 'ipconfig.exe'],
  fsutil: ['System32', 'fsutil.exe'],
  sfc: ['System32', 'sfc.exe'],
  dism: ['System32', 'dism.exe'],
  chkdsk: ['System32', 'chkdsk.exe'],
  pnputil: ['System32', 'pnputil.exe'],
  explorer: ['explorer.exe'],
  icacls: ['System32', 'icacls.exe']
};

export function resolveBinary(id: AllowedBinary): string {
  const parts = RELATIVE_PATHS[id];
  if (!parts) throw new ExecError('BINARY_NOT_ALLOWED', `Binário não permitido: ${String(id)}`);
  return join(SYSTEM_ROOT(), ...parts);
}

export class ExecError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: { stdout?: string; stderr?: string; exitCode?: number | null }
  ) {
    super(message);
    this.name = 'ExecError';
  }
}

export interface ExecOptions {
  timeoutMs?: number;
  maxBufferBytes?: number;
  input?: string;
  encoding?: 'utf8' | 'oem';
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

const MAX_ARG_LENGTH = 8192;
const MAX_ARGS = 64;

export function validateArgs(args: readonly unknown[]): string[] {
  if (!Array.isArray(args) || args.length > MAX_ARGS) {
    throw new ExecError('INVALID_ARGS', 'Lista de argumentos inválida');
  }
  return args.map((a) => {
    if (typeof a !== 'string') throw new ExecError('INVALID_ARGS', 'Argumento não textual');
    if (a.length > MAX_ARG_LENGTH) throw new ExecError('INVALID_ARGS', 'Argumento muito longo');
    if (a.includes('\0')) throw new ExecError('INVALID_ARGS', 'Argumento contém caractere nulo');
    return a;
  });
}

export function runBinary(id: AllowedBinary, args: readonly string[], opts: ExecOptions = {}): Promise<ExecResult> {
  if (process.platform !== 'win32') {
    return Promise.reject(new ExecError('UNSUPPORTED_PLATFORM', 'Disponível apenas no Windows'));
  }
  const file = resolveBinary(id);
  if (!existsSync(file)) {
    return Promise.reject(new ExecError('BINARY_MISSING', `Binário não encontrado: ${file}`));
  }
  const safeArgs = validateArgs(args);
  const timeout = Math.min(Math.max(opts.timeoutMs ?? 15000, 500), 120000);
  const maxBuffer = Math.min(opts.maxBufferBytes ?? 8 * 1024 * 1024, 64 * 1024 * 1024);

  const decodeBuf = (b: Buffer | string): string => {
    if (typeof b === 'string') return b;
    return opts.encoding === 'oem' ? decodeOemConsoleBuffer(b, 850) : b.toString('utf8');
  };

  return new Promise((resolve, reject) => {
    const child = execFile(
      file,
      safeArgs,
      { timeout, maxBuffer, windowsHide: true, shell: false, encoding: 'buffer', killSignal: 'SIGKILL' },
      (error, stdoutBuf, stderrBuf) => {
        const stdout = decodeBuf(stdoutBuf);
        const stderr = decodeBuf(stderrBuf);
        const exitCode = typeof child.exitCode === 'number' ? child.exitCode : -1;
        if (error) {
          const anyErr = error as NodeJS.ErrnoException & { killed?: boolean; code?: unknown };
          if (anyErr.killed) {
            reject(new ExecError('TIMEOUT', `Tempo limite excedido (${timeout} ms)`, { stdout, stderr, exitCode }));
            return;
          }
          if (typeof anyErr.code === 'number') {
            // Saída com código diferente de zero: devolve o resultado para o chamador decidir.
            resolve({ stdout, stderr, exitCode: anyErr.code });
            return;
          }
          reject(new ExecError('EXEC_FAILED', anyErr.message, { stdout, stderr, exitCode }));
          return;
        }
        resolve({ stdout, stderr, exitCode: 0 });
      }
    );
    if (opts.input !== undefined) {
      child.stdin?.end(opts.input, 'utf8');
    } else {
      child.stdin?.end();
    }
  });
}

/** Inicia um processo persistente (ex.: amostrador de desempenho). */
export function spawnBinary(id: AllowedBinary, args: readonly string[]): ChildProcess {
  if (process.platform !== 'win32') throw new ExecError('UNSUPPORTED_PLATFORM', 'Disponível apenas no Windows');
  const file = resolveBinary(id);
  if (!existsSync(file)) throw new ExecError('BINARY_MISSING', `Binário não encontrado: ${file}`);
  return spawn(file, validateArgs(args), { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
}

/** Inicia um binário da allowlist desacoplado (ex.: reiniciar explorer.exe sem shell). */
export function spawnDetachedBinary(id: AllowedBinary, args: readonly string[]): void {
  if (process.platform !== 'win32') throw new ExecError('UNSUPPORTED_PLATFORM', 'Disponível apenas no Windows');
  const file = resolveBinary(id);
  if (!existsSync(file)) throw new ExecError('BINARY_MISSING', `Binário não encontrado: ${file}`);
  const child = spawn(file, validateArgs(args), { detached: true, shell: false, stdio: 'ignore' });
  child.unref();
}
