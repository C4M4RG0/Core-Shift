import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  dialog: { showMessageBoxSync: vi.fn() }
}));

import {
  BoundedTailBuffer,
  ExecError,
  parseCommandProgressPct,
  runBinary,
  runLongBinary,
  type LongExecSpawnFn
} from '@core/security/exec';
import { CoreDatabase } from '@core/storage/database';
import { SystemMaintenanceService, type MaintenanceExecutor } from '@core/tools/maintenance-service';
import type { MaintenanceQueueState } from '@shared/types/maintenance';
import type { SystemInfo } from '@shared/types/system';
import { confirmCloseDuringMaintenance } from '@main/windows/close-guard';
import { SystemMaintenanceTab } from '../src/renderer/components/SystemMaintenanceTab';

const tempDirs: string[] = [];

function makeDb(): CoreDatabase {
  const dir = mkdtempSync(join(tmpdir(), 'coreshift-maint-e2-'));
  tempDirs.push(dir);
  return new CoreDatabase(join(dir, 'test.sqlite'));
}

const fakeSystemInfo = {
  os: { userIsAdmin: true },
  volumes: [{ letter: 'C:', fileSystem: 'NTFS', sizeBytes: 500_000_000_000, freeBytes: 200_000_000_000 }]
} as unknown as SystemInfo;

function createFakeChildProcess(): {
  child: ChildProcess;
  stdout: PassThrough;
  stderr: PassThrough;
  killCalls: Array<string | number | undefined>;
} {
  const emitter = new EventEmitter();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const stdin = new PassThrough();
  const killCalls: Array<string | number | undefined> = [];

  const child = Object.assign(emitter, {
    stdout,
    stderr,
    stdin,
    pid: 12345,
    exitCode: null as number | null,
    killed: false,
    kill(signal?: NodeJS.Signals | number) {
      killCalls.push(signal);
      (child as { killed: boolean }).killed = true;
      return true;
    }
  }) as unknown as ChildProcess;

  return { child, stdout, stderr, killCalls };
}

afterEach(() => {
  vi.useRealTimers();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('v2.1.2 Etapa 2 — Execução longa sem SIGKILL em 2 min, motivos separados e aviso ao fechar', () => {
  it('operação longa (DISM) que passa de 120s NÃO é encerrada, muda para "Demorando mais que o normal" e termina com sucesso', async () => {
    vi.useFakeTimers();
    const fake = createFakeChildProcess();
    const spawnFn: LongExecSpawnFn = () => fake.child;

    const slowEvents: number[] = [];
    const progressEvents: Array<{ elapsedMs: number; progressPct: number | null; slowRunning: boolean }> = [];

    const runPromise = runLongBinary('dism', ['/Online', '/Cleanup-Image', '/RestoreHealth'], {
      expectedDurationMs: 120_000,
      spawnFn,
      onSlow: (elapsed) => slowEvents.push(elapsed),
      onProgress: (p) => progressEvents.push({ elapsedMs: p.elapsedMs, progressPct: p.progressPct, slowRunning: p.slowRunning })
    });

    // Emite saída sem porcentagem inicialmente
    fake.stdout.write('Ferramenta de Gerenciamento e Manutenção de Imagens\r\n');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fake.killCalls).toHaveLength(0);
    expect(slowEvents).toHaveLength(0);

    // Passa de 120s (chega a 180s): NÃO pode matar o processo, deve sinalizar slowRunning
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fake.killCalls).toHaveLength(0);
    expect(slowEvents.length).toBeGreaterThanOrEqual(1);
    expect(progressEvents.some((p) => p.slowRunning)).toBe(true);

    // Emite progresso real reportado pelo DISM e finaliza aos 240s com código 0
    fake.stdout.write('[========================== 62.5% ====]\r\n');
    await vi.advanceTimersByTimeAsync(60_000);
    fake.stdout.write('[==========================100.0%==========================]\r\n');
    fake.stdout.end();
    fake.stderr.end();
    fake.child.emit('close', 0, null);

    const result = await runPromise;
    expect(fake.killCalls).toHaveLength(0);
    expect(result.exitCode).toBe(0);
    expect(result.slowRunning).toBe(true);
    expect(result.elapsedMs).toBeGreaterThanOrEqual(240_000);
    expect(result.terminationReason).toBe('completed');
    expect(progressEvents.some((p) => p.progressPct === 62.5)).toBe(true);
  });

  it('comando rápido via runBinary continua limitado a 120s e diferencia motivo timeout', async () => {
    vi.useFakeTimers();
    let capturedTimeout: number | undefined;
    const fakeExecFile = ((
      _file: string,
      _args: readonly string[],
      options: { timeout?: number },
      cb: (err: Error | null, stdout: Buffer, stderr: Buffer) => void
    ) => {
      capturedTimeout = options.timeout;
      const fake = createFakeChildProcess();
      setTimeout(() => {
        const err = Object.assign(new Error('Command timed out'), { killed: true, signal: 'SIGKILL' });
        cb(err, Buffer.from(''), Buffer.from(''));
      }, options.timeout ?? 1000);
      return fake.child;
    }) as unknown as typeof import('node:child_process').execFile;

    // Prazo acima de 120s é recusado explicitamente (nunca reduzido em silêncio)
    await expect(
      runBinary('ipconfig', ['/flushdns'], {
        timeoutMs: 999_999,
        execFileFn: fakeExecFile
      })
    ).rejects.toSatisfy((err: unknown) => err instanceof ExecError && err.code === 'TIMEOUT_EXCEEDS_MAX');

    const p = runBinary('ipconfig', ['/flushdns'], {
      timeoutMs: 120_000,
      execFileFn: fakeExecFile
    });
    const assertion = expect(p).rejects.toSatisfy((err: unknown) => {
      return err instanceof ExecError && err.code === 'TIMEOUT' && err.details?.terminationReason === 'timeout';
    });

    await vi.advanceTimersByTimeAsync(120_000);
    await assertion;
    expect(capturedTimeout).toBe(120_000);
  });

  it('diferencia todos os motivos de encerramento: requested-termination, output-limit-exceeded, spawn-error e native-exit-code', async () => {
    // 1. spawn-error
    {
      const fake = createFakeChildProcess();
      const p = runLongBinary('sfc', ['/scannow'], { spawnFn: () => fake.child });
      fake.child.emit('error', Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
      await expect(p).rejects.toSatisfy(
        (err: unknown) => err instanceof ExecError && err.code === 'SPAWN_ERROR' && err.details?.terminationReason === 'spawn-error'
      );
    }

    // 2. requested-termination (via AbortSignal explícito)
    {
      const fake = createFakeChildProcess();
      const controller = new AbortController();
      const p = runLongBinary('sfc', ['/scannow'], { spawnFn: () => fake.child, signal: controller.signal });
      controller.abort();
      fake.child.emit('close', null, 'SIGTERM');
      await expect(p).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof ExecError &&
          err.code === 'REQUESTED_TERMINATION' &&
          err.details?.terminationReason === 'requested-termination'
      );
    }

    // 3. output-limit-exceeded (quando abortOnOutputLimit=true)
    {
      const fake = createFakeChildProcess();
      const p = runLongBinary('chkdsk', ['C:', '/scan'], {
        spawnFn: () => fake.child,
        maxOutputBytes: 64,
        abortOnOutputLimit: true
      });
      fake.stdout.write('X'.repeat(200));
      fake.child.emit('close', null, 'SIGTERM');
      await expect(p).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof ExecError &&
          err.code === 'OUTPUT_LIMIT_EXCEEDED' &&
          err.details?.terminationReason === 'output-limit-exceeded'
      );
    }

    // 4. native-exit-code
    {
      const fake = createFakeChildProcess();
      const p = runLongBinary('dism', ['/Online', '/Cleanup-Image', '/RestoreHealth'], {
        spawnFn: () => fake.child
      });
      fake.stderr.write('Error: 0x800f081f');
      fake.stdout.end();
      fake.stderr.end();
      fake.child.emit('close', 87, null);
      const res = await p;
      expect(res.exitCode).toBe(87);
      expect(res.terminationReason).toBe('native-exit-code');
    }
  });

  it('limita memória da saída em fluxo guardando apenas o final e extrai porcentagem somente quando informada', () => {
    const tail = new BoundedTailBuffer(1024);
    for (let i = 0; i < 200; i++) {
      tail.append(Buffer.from(`Linha de progresso número ${i.toString().padStart(4, '0')} — payload\n`));
    }
    expect(tail.byteLength).toBeLessThanOrEqual(1024);
    expect(tail.truncated).toBe(true);
    const text = tail.toBuffer().toString('utf8');
    expect(text).toContain('0199');
    expect(text).not.toContain('0000');

    expect(parseCommandProgressPct('[===== 42.5% =====]')).toBe(42.5);
    expect(parseCommandProgressPct('Verificação 78% concluída.')).toBe(78);
    expect(parseCommandProgressPct('Verification 100% complete.')).toBe(100);
    expect(parseCommandProgressPct('Iniciando verificação de arquivos...')).toBeNull();
  });

  it('avisa antes de fechar o app quando há manutenção em andamento e não bloqueia quando está ocioso', () => {
    const showBox = vi.fn();

    // Ocioso: permite fechar sem abrir diálogo
    expect(confirmCloseDuringMaintenance(null, () => false, showBox)).toBe(true);
    expect(showBox).not.toHaveBeenCalled();

    // Em andamento + usuário escolhe "Continuar aberto" (botão 0)
    showBox.mockReturnValueOnce(0);
    expect(confirmCloseDuringMaintenance(null, () => true, showBox)).toBe(false);
    expect(showBox).toHaveBeenCalledTimes(1);
    const optsArg = showBox.mock.calls[0]?.[0] as { message?: string; detail?: string };
    expect(optsArg.detail).not.toMatch(/não interrompe/i);
    expect(optsArg.detail).toMatch(/pode interromper/i);
    expect(optsArg.detail).toMatch(/segundo plano/i);
    expect(optsArg.detail).toMatch(/resultado.*não será registrado/i);

    // Em andamento + usuário escolhe "Fechar mesmo assim" (botão 1)
    showBox.mockReturnValueOnce(1);
    expect(confirmCloseDuringMaintenance(null, () => true, showBox)).toBe(true);
  });

  it('fila de manutenção e interface exibem "Demorando mais que o normal", tempo decorrido e "Não disponível" sem porcentagem', async () => {
    const db = makeDb();
    const states: MaintenanceQueueState[] = [];

    const executor: MaintenanceExecutor = {
      async runCommand() {
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      async runLongCommand(_binary, _args, hooks) {
        hooks?.onProgress?.({
          elapsedMs: 135_000,
          progressPct: null,
          outputExcerpt: 'Processando componentes...',
          slowRunning: true
        });
        hooks?.onSlow?.(135_000);
        return {
          exitCode: 0,
          stdout: 'Concluído.',
          stderr: '',
          elapsedMs: 140_000,
          slowRunning: true,
          outputTruncated: false,
          terminationReason: 'completed'
        };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    };

    const svc = new SystemMaintenanceService(
      { getSystemInfo: async () => fakeSystemInfo },
      { flushDns: async () => ({ ok: true, message: 'OK', executedAt: Date.now() }) },
      {
        scan: async () => ({ scanId: 's1', scannedAt: Date.now(), categories: [], totalReclaimableBytes: 0, totalFiles: 0 }),
        preparePlan: async () => ({
          planId: 'p1',
          scanId: 's1',
          createdAt: Date.now(),
          categories: [],
          fileCount: 0,
          directoryCount: 0,
          totalBytes: 0,
          sampleFiles: [],
          requiresConfirmation: true
        }),
        getPlanPreview: () => null,
        executePlan: async () => ({
          planId: 'p1',
          executedAt: Date.now(),
          reclaimedBytes: 0,
          deletedFiles: 0,
          skippedFiles: 0,
          errors: []
        })
      },
      db,
      executor,
      undefined,
      (s) => states.push(s)
    );

    await svc.startMaintenance({
      operations: ['dism-restore'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svc.waitForIdle();

    const slowState = states.find((s) => s.items[0]?.slowRunning === true);
    expect(slowState).toBeDefined();
    expect(slowState!.items[0]!.progressPct).toBeNull();
    expect(slowState!.items[0]!.elapsedMs).toBe(135_000);

    // Renderização da UI durante estado slowRunning sem porcentagem
    const html = renderToStaticMarkup(
      React.createElement(SystemMaintenanceTab, { initialQueue: slowState })
    );
    expect(html).toContain('Demorando mais que o normal');
    expect(html).toContain('Progresso: Não disponível');
    expect(html).toContain('Tempo decorrido:');
    db.close();
  });
});
