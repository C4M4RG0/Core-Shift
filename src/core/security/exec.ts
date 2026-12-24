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
 *  - Comandos rápidos (`runBinary`) possuem teto de 120 s e limite de saída.
 *  - Operações longas de manutenção (`runLongBinary`: DISM, SFC e CHKDSK) usam leitura
 *    em fluxo com buffer circular (tail), nunca encerram à força por tempo limite e
 *    sinalizam "Demorando mais que o normal" ao passar do tempo esperado.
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
  | 'attrib'
  | 'sfc'
  | 'dism'
  | 'chkdsk'
  | 'pnputil'
  | 'explorer'
  | 'icacls';

export type LongAllowedBinary = 'dism' | 'sfc' | 'chkdsk' | 'pnputil';

export type ExecTerminationReason =
  | 'completed'
  | 'native-exit-code'
  | 'timeout'
  | 'requested-termination'
  | 'output-limit-exceeded'
  | 'spawn-error';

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
  attrib: ['System32', 'attrib.exe'],
  sfc: ['System32', 'sfc.exe'],
  dism: ['System32', 'dism.exe'],
  chkdsk: ['System32', 'chkdsk.exe'],
  pnputil: ['System32', 'pnputil.exe'],
  explorer: ['explorer.exe'],
  icacls: ['System32', 'icacls.exe']
};

const LONG_ALLOWED_SET = new Set<string>(['dism', 'sfc', 'chkdsk', 'pnputil']);

export function resolveBinary(id: AllowedBinary): string {
  const parts = RELATIVE_PATHS[id];
  if (!parts) throw new ExecError('BINARY_NOT_ALLOWED', `Binário não permitido: ${String(id)}`);
  return join(SYSTEM_ROOT(), ...parts);
}

export class ExecError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: {
      stdout?: string;
      stderr?: string;
      exitCode?: number | null;
      terminationReason?: ExecTerminationReason;
    }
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
  signal?: AbortSignal;
  /** Injetável apenas para testes automatizados sem executar binários reais. */
  execFileFn?: typeof execFile;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  terminationReason?: ExecTerminationReason;
}

export interface LongExecProgress {
  elapsedMs: number;
  progressPct: number | null;
  outputExcerpt: string;
  slowRunning: boolean;
}

export type LongExecSpawnFn = (
  file: string,
  args: readonly string[],
  options: { windowsHide: true; shell: false; stdio: ['pipe', 'pipe', 'pipe'] }
) => ChildProcess;

export interface LongExecOptions {
  encoding?: 'utf8' | 'oem';
  /** Tempo esperado antes de sinalizar "Demorando mais que o normal" (padrão 120s). Nunca encerra o processo. */
  expectedDurationMs?: number;
  /** Limite máximo de bytes retidos por stream (mantém o final da saída). Padrão: 64 KiB. */
  maxOutputBytes?: number;
  /** Se true, aborta com OUTPUT_LIMIT_EXCEEDED ao exceder maxOutputBytes (padrão false: descarta início e continua). */
  abortOnOutputLimit?: boolean;
  /** Intervalo de emissão de tempo decorrido (padrão 1000 ms). */
  progressIntervalMs?: number;
  signal?: AbortSignal;
  onProgress?: (progress: LongExecProgress) => void;
  onSlow?: (elapsedMs: number) => void;
  /** Injetável apenas para testes automatizados sem executar binários reais. */
  spawnFn?: LongExecSpawnFn;
}

export interface LongExecResult extends ExecResult {
  elapsedMs: number;
  slowRunning: boolean;
  outputTruncated: boolean;
  terminationReason: ExecTerminationReason;
}

/**
 * Buffer de cauda com memória estritamente limitada: mantém apenas os últimos `maxBytes`
 * recebidos de um stream, descartando o prefixo mais antigo.
 */
export class BoundedTailBuffer {
  private chunks: Buffer[] = [];
  private currentBytes = 0;
  private wasTruncated = false;

  constructor(public readonly maxBytes: number) {
    if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
      throw new RangeError('maxBytes deve ser positivo');
    }
  }

  get byteLength(): number {
    return this.currentBytes;
  }

  get truncated(): boolean {
    return this.wasTruncated;
  }

  append(chunk: Buffer | string): void {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    if (buf.length === 0) return;

    if (buf.length >= this.maxBytes) {
      this.chunks = [Buffer.from(buf.subarray(buf.length - this.maxBytes))];
      this.currentBytes = this.maxBytes;
      this.wasTruncated = true;
      return;
    }

    this.chunks.push(buf);
    this.currentBytes += buf.length;

    while (this.currentBytes > this.maxBytes && this.chunks.length > 0) {
      const overflow = this.currentBytes - this.maxBytes;
      const first = this.chunks[0]!;
      if (first.length <= overflow) {
        this.chunks.shift();
        this.currentBytes -= first.length;
      } else {
        this.chunks[0] = Buffer.from(first.subarray(overflow));
        this.currentBytes -= overflow;
      }
      this.wasTruncated = true;
    }
  }

  toBuffer(): Buffer {
    return this.chunks.length === 0 ? Buffer.alloc(0) : Buffer.concat(this.chunks, this.currentBytes);
  }
}

/**
 * Extrai porcentagem real somente quando a saída do comando a informa explicitamente
 * (ex.: DISM `[==== 42.5% ====]`, SFC `Verificação 78% concluída`, CHKDSK `42 percent complete`).
 * Nunca inventa estimativa quando ausente.
 */
export function parseCommandProgressPct(text: string): number | null {
  if (!text) return null;
  const matches = [...text.matchAll(/(\d{1,3}(?:[.,]\d)?)\s*(?:%|percent\b|por\s+cento\b)/gi)];
  if (matches.length === 0) return null;
  const raw = matches[matches.length - 1]?.[1]?.replace(',', '.');
  if (!raw) return null;
  const val = Number(raw);
  if (!Number.isFinite(val) || val < 0 || val > 100) return null;
  return Math.round(val * 10) / 10;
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

function decodeConsoleBuffer(b: Buffer | string, encoding: 'utf8' | 'oem' = 'utf8'): string {
  if (typeof b === 'string') return b;
  return encoding === 'oem' ? decodeOemConsoleBuffer(b) : b.toString('utf8');
}

export function runBinary(id: AllowedBinary, args: readonly string[], opts: ExecOptions = {}): Promise<ExecResult> {
  if (process.platform !== 'win32') {
    return Promise.reject(new ExecError('UNSUPPORTED_PLATFORM', 'Disponível apenas no Windows'));
  }
  const file = resolveBinary(id);
  if (!opts.execFileFn && !existsSync(file)) {
    return Promise.reject(new ExecError('BINARY_MISSING', `Binário não encontrado: ${file}`));
  }
  const safeArgs = validateArgs(args);
  if (opts.timeoutMs !== undefined && opts.timeoutMs > 120000) {
    return Promise.reject(
      new ExecError(
        'TIMEOUT_EXCEEDS_MAX',
        `timeoutMs (${opts.timeoutMs} ms) excede o limite de 120000 ms de runBinary; utilize runLongBinary para comandos longos.`
      )
    );
  }
  const timeout = Math.max(opts.timeoutMs ?? 15000, 500);
  const maxBuffer = Math.min(opts.maxBufferBytes ?? 8 * 1024 * 1024, 64 * 1024 * 1024);
  const execFn = opts.execFileFn ?? execFile;

  return new Promise((resolve, reject) => {
    let abortRequested = false;
    const child = execFn(
      file,
      safeArgs,
      { timeout, maxBuffer, windowsHide: true, shell: false, encoding: 'buffer', killSignal: 'SIGKILL' },
      (error, stdoutBuf, stderrBuf) => {
        if (opts.signal) opts.signal.removeEventListener('abort', onAbort);
        const stdout = decodeConsoleBuffer(stdoutBuf, opts.encoding);
        const stderr = decodeConsoleBuffer(stderrBuf, opts.encoding);
        const exitCode = typeof child.exitCode === 'number' ? child.exitCode : -1;
        if (error) {
          const anyErr = error as NodeJS.ErrnoException & { killed?: boolean; code?: unknown };
          if (abortRequested || opts.signal?.aborted) {
            reject(
              new ExecError('REQUESTED_TERMINATION', 'Execução encerrada a pedido.', {
                stdout,
                stderr,
                exitCode,
                terminationReason: 'requested-termination'
              })
            );
            return;
          }
          if (anyErr.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
            reject(
              new ExecError('OUTPUT_LIMIT_EXCEEDED', `Limite de saída excedido (${maxBuffer} bytes).`, {
                stdout,
                stderr,
                exitCode,
                terminationReason: 'output-limit-exceeded'
              })
            );
            return;
          }
          if (anyErr.killed) {
            reject(
              new ExecError('TIMEOUT', `Tempo limite excedido (${timeout} ms)`, {
                stdout,
                stderr,
                exitCode,
                terminationReason: 'timeout'
              })
            );
            return;
          }
          if (typeof anyErr.code === 'number') {
            // Saída com código diferente de zero: devolve o resultado para o chamador decidir.
            resolve({ stdout, stderr, exitCode: anyErr.code, terminationReason: 'native-exit-code' });
            return;
          }
          reject(
            new ExecError('SPAWN_ERROR', anyErr.message, {
              stdout,
              stderr,
              exitCode,
              terminationReason: 'spawn-error'
            })
          );
          return;
        }
        resolve({ stdout, stderr, exitCode: 0, terminationReason: 'completed' });
      }
    );

    const onAbort = () => {
      abortRequested = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
    };
    if (opts.signal) {
      if (opts.signal.aborted) {
        onAbort();
      } else {
        opts.signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    if (opts.input !== undefined) {
      child.stdin?.end(opts.input, 'utf8');
    } else {
      child.stdin?.end();
    }
  });
}

/**
 * Execução longa dedicada exclusivamente a DISM, SFC e CHKDSK.
 *
 * - Usa a mesma allowlist e caminho absoluto em System32 (`shell: false`).
 * - Lê stdout e stderr em fluxo com `BoundedTailBuffer` (memória limitada, guarda o final).
 * - NUNCA encerra o processo à força por tempo limite: ao passar de `expectedDurationMs`
 *   (padrão 120s), dispara `onSlow` e continua até o término natural do processo.
 * - Diferencia explicitamente os motivos de encerramento.
 */
export function runLongBinary(
  id: LongAllowedBinary,
  args: readonly string[],
  opts: LongExecOptions = {}
): Promise<LongExecResult> {
  if (process.platform !== 'win32') {
    return Promise.reject(new ExecError('UNSUPPORTED_PLATFORM', 'Disponível apenas no Windows'));
  }
  if (!LONG_ALLOWED_SET.has(id)) {
    return Promise.reject(new ExecError('BINARY_NOT_ALLOWED', `Binário não permitido em execução longa: ${String(id)}`));
  }
  const file = resolveBinary(id);
  if (!opts.spawnFn && !existsSync(file)) {
    return Promise.reject(new ExecError('BINARY_MISSING', `Binário não encontrado: ${file}`));
  }
  const safeArgs = validateArgs(args);
  const encoding = opts.encoding ?? 'oem';
  const expectedDurationMs = Math.max(opts.expectedDurationMs ?? 120_000, 1000);
  const maxOutputBytes = Math.min(Math.max(opts.maxOutputBytes ?? 64 * 1024, 32), 4 * 1024 * 1024);
  const progressIntervalMs = Math.max(opts.progressIntervalMs ?? 1000, 200);
  const spawnFn: LongExecSpawnFn = opts.spawnFn ?? ((f, a, o) => spawn(f, [...a], o));

  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const stdoutTail = new BoundedTailBuffer(maxOutputBytes);
    const stderrTail = new BoundedTailBuffer(maxOutputBytes);
    let totalStdoutBytes = 0;
    let totalStderrBytes = 0;
    let slowRunning = false;
    let lastProgressPct: number | null = null;
    let settled = false;
    let abortRequested = false;
    let outputLimitAborted = false;

    const child = spawnFn(file, safeArgs, {
      windowsHide: true,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    // Nunca responde automaticamente a prompts interativos (fecha stdin imediatamente)
    try {
      child.stdin?.end();
    } catch {
      // ignore
    }

    const buildExcerpt = (): string => {
      const out = decodeConsoleBuffer(stdoutTail.toBuffer(), encoding);
      const err = decodeConsoleBuffer(stderrTail.toBuffer(), encoding);
      const combined = [out, err].filter(Boolean).join('\n');
      return combined.length > 4000 ? combined.slice(-4000) : combined;
    };

    const emitProgress = () => {
      if (settled) return;
      opts.onProgress?.({
        elapsedMs: Date.now() - startedAt,
        progressPct: lastProgressPct,
        outputExcerpt: buildExcerpt(),
        slowRunning
      });
    };

    const slowTimer = setTimeout(() => {
      if (settled) return;
      slowRunning = true;
      const elapsed = Date.now() - startedAt;
      opts.onSlow?.(elapsed);
      emitProgress();
    }, expectedDurationMs);

    const progressTimer = setInterval(() => {
      if (settled) return;
      if (!slowRunning && Date.now() - startedAt >= expectedDurationMs) {
        slowRunning = true;
        opts.onSlow?.(Date.now() - startedAt);
      }
      emitProgress();
    }, progressIntervalMs);

    const cleanup = () => {
      clearTimeout(slowTimer);
      clearInterval(progressTimer);
      if (opts.signal) opts.signal.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      abortRequested = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
    };

    if (opts.signal) {
      if (opts.signal.aborted) {
        onAbort();
      } else {
        opts.signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    const handleChunk = (chunk: Buffer | string, isStderr: boolean) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      if (isStderr) {
        totalStderrBytes += buf.length;
        stderrTail.append(buf);
      } else {
        totalStdoutBytes += buf.length;
        stdoutTail.append(buf);
      }

      if (opts.abortOnOutputLimit && totalStdoutBytes + totalStderrBytes > maxOutputBytes) {
        outputLimitAborted = true;
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
        return;
      }

      const decodedChunk = decodeConsoleBuffer(buf, encoding);
      const pct = parseCommandProgressPct(decodedChunk);
      if (pct !== null) {
        lastProgressPct = pct;
      }
      emitProgress();
    };

    child.stdout?.on('data', (chunk: Buffer | string) => handleChunk(chunk, false));
    child.stderr?.on('data', (chunk: Buffer | string) => handleChunk(chunk, true));

    child.once('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      const stdout = decodeConsoleBuffer(stdoutTail.toBuffer(), encoding);
      const stderr = decodeConsoleBuffer(stderrTail.toBuffer(), encoding);
      reject(
        new ExecError('SPAWN_ERROR', `Falha ao iniciar ${id}: ${err.message}`, {
          stdout,
          stderr,
          exitCode: -1,
          terminationReason: 'spawn-error'
        })
      );
    });

    child.once('close', (code, signal) => {
      if (settled) return;
      settled = true;
      cleanup();
      const elapsedMs = Date.now() - startedAt;
      const stdout = decodeConsoleBuffer(stdoutTail.toBuffer(), encoding);
      const stderr = decodeConsoleBuffer(stderrTail.toBuffer(), encoding);
      const outputTruncated = stdoutTail.truncated || stderrTail.truncated;

      if (outputLimitAborted) {
        reject(
          new ExecError('OUTPUT_LIMIT_EXCEEDED', `Saída excedeu o limite configurado (${maxOutputBytes} bytes).`, {
            stdout,
            stderr,
            exitCode: typeof code === 'number' ? code : -1,
            terminationReason: 'output-limit-exceeded'
          })
        );
        return;
      }

      if (abortRequested || opts.signal?.aborted) {
        reject(
          new ExecError(
            'REQUESTED_TERMINATION',
            'Processo encerrado a pedido. O serviço do Windows pode continuar executando o reparo em segundo plano.',
            {
              stdout,
              stderr,
              exitCode: typeof code === 'number' ? code : -1,
              terminationReason: 'requested-termination'
            }
          )
        );
        return;
      }

      const exitCode = typeof code === 'number' ? code : -1;
      const terminationReason: ExecTerminationReason =
        exitCode === 0 && !signal
          ? 'completed'
          : signal
            ? 'requested-termination'
            : 'native-exit-code';

      resolve({
        stdout,
        stderr,
        exitCode,
        elapsedMs,
        slowRunning,
        outputTruncated,
        terminationReason
      });
    });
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
