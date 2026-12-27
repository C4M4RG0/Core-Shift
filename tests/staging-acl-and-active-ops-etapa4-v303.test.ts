import { existsSync, readFileSync, readdirSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const handlers = vi.hoisted(() => new Map<string, (event: unknown, args: unknown) => Promise<unknown>>());
vi.mock('electron', () => ({
  app: { getName: () => 'x', getVersion: () => 'x', getPath: () => 'x' },
  ipcMain: {
    removeHandler: () => {},
    handle: (channel: string, fn: (event: unknown, args: unknown) => Promise<unknown>) => handlers.set(channel, fn)
  },
  shell: {}, clipboard: {}, dialog: {}, BrowserWindow: class {}
}));
vi.mock('@main/security/policy', async (original) => ({
  ...(await original<typeof import('@main/security/policy')>()),
  validateIpcSender: () => true
}));

import type { ExecOptions, ExecResult } from '@core/security/exec';
import { cleanupStagingDir, createRestrictedStagingDir } from '@core/security/verified-staging';
import type { AppLogger } from '@core/storage/logger';
import type { IpcDeps } from '@main/ipc/handlers/types';
import { registerIpcHandlers } from '@main/ipc/register';
import { ActiveOperationsRegistry } from '@main/windows/active-operations';
import { IPC_INVOKE } from '@shared/constants/ipc-channels';

const SID = 'S-1-5-21-1111111111-2222222222-3333333333-1001';
const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  dirs.splice(0).forEach(cleanupStagingDir);
});

/** Nenhuma permissão real é alterada: PowerShell e icacls são falsos. */
async function stage(over: { sid?: string; sidExit?: number; icacls?: () => ExecResult } = {}) {
  const runner = vi.fn(async (bin: string, _args: readonly string[], _options?: ExecOptions): Promise<ExecResult> =>
    bin === 'icacls'
      ? (over.icacls?.() ?? { exitCode: 0, stdout: '', stderr: '' })
      : { exitCode: over.sidExit ?? 0, stdout: JSON.stringify({ sid: over.sid ?? SID }), stderr: '' }
  );
  const warn = vi.fn();
  const dir = await createRestrictedStagingDir('coreshift-t', {
    applyWindowsAcl: true, runner, logger: { warn } as unknown as AppLogger
  });
  dirs.push(dir);
  return { dir, warn, icacls: runner.mock.calls.filter((c) => c[0] === 'icacls').map((c) => c[1]) };
}

describe('v3.0.3 Etapa 4 — restrição da pasta temporária', () => {
  it.each(['José', '山田', 'Maria Silva'])('usuário "%s": identifica pelo SID, nunca pelo nome', async (username) => {
    vi.spyOn(os, 'userInfo').mockReturnValue({ username } as ReturnType<typeof os.userInfo>);
    const t = await stage();
    expect(t.icacls).toEqual([
      [t.dir, '/inheritance:r', '/grant:r', `*${SID}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F']
    ]);
    expect(t.warn).not.toHaveBeenCalled();
  });

  it.each<[string, Parameters<typeof stage>[0], number]>([
    ['icacls com código de erro', { icacls: () => ({ exitCode: 1332, stdout: '', stderr: 'x' }) }, 1],
    ['icacls que não executa', { icacls: () => { throw new Error('spawn'); } }, 1],
    ['SID que não pôde ser lido', { sidExit: 1 }, 0],
    ['SID fora do formato', { sid: 'Todos:(F) /T' }, 0]
  ])('%s: registra no log e a pasta continua utilizável', async (_label, over, icaclsCalls) => {
    const t = await stage(over);
    expect(t.icacls).toHaveLength(icaclsCalls);
    expect(t.warn).toHaveBeenCalledTimes(1);
    expect(t.warn.mock.calls[0]![1]).toMatch(/restrição de acesso.*não foi aplicada/);
    expect(existsSync(t.dir)).toBe(true);
  });

  it('os dois serviços de drivers informam o log', () => {
    for (const f of ['src/core/drivers-center/drivers-center-service.ts', 'src/core/gpu-drivers/gpu-drivers-service.ts']) {
      expect(readFileSync(f, 'utf8')).toMatch(/createRestrictedStagingDir\('[a-z-]+', \{ logger: this\.logger \}\)/);
    }
  });

  it.skipIf(process.platform !== 'win32')('o script real devolve o SID do usuário (somente leitura)', async () => {
    const { runScriptJson } = await import('@core/security/powershell');
    const res = await runScriptJson<{ sid: string }>('current-user-sid', {}, 60_000);
    expect(res.sid).toMatch(/^S-1-\d+(-\d+)+$/);
  }, 90_000);
});

describe('v3.0.3 Etapa 4 — aviso ao fechar durante limpeza e otimizações', () => {
  function setup() {
    handlers.clear();
    const activeOps = new ActiveOperationsRegistry();
    let settle!: { resolve: (v: unknown) => void; reject: (e: Error) => void };
    const pending = vi.fn(() => new Promise((resolve, reject) => (settle = { resolve, reject })));
    const anything: unknown = new Proxy(() => {}, { get: () => anything, apply: () => undefined });
    const deps = new Proxy(
      {
        activeOps,
        hardware: { getSystemInfo: async () => ({ os: {}, board: {}, gpus: [] }) },
        engine: { apply: pending, revertSnapshot: pending },
        cleanup: { executePlan: pending, execute: pending }
      } as Record<string, unknown>,
      { get: (t, k: string) => t[k] ?? anything }
    ) as unknown as IpcDeps;
    registerIpcHandlers(deps);
    return { activeOps, pending, settle: () => settle, call: (channel: string, args: unknown) => handlers.get(channel)!({}, args) };
  }
  const PLAN = 'clean-plan-1700000000000-abcdef12';
  const OPS: Array<[string, string, unknown, RegExp]> = [
    ['limpeza assistida', IPC_INVOKE.cleanupExecute, { planId: PLAN, confirmed: true }, /^Limpeza/],
    ['aplicação', IPC_INVOKE.optimizationsApply, { ids: ['x-opt'], confirmed: true }, /^Aplicação de otimizações$/],
    ['reversão', IPC_INVOKE.backupRevert, { snapshotId: 'snap-1700000000000-abc', confirmed: true }, /^Reversão de otimizações$/]
  ];
  const report = { snapshotId: 's', executedAt: 1, summary: {}, items: [] };

  it.each(OPS)('%s: avisa uma única vez e sai do registro após sucesso, falha e exceção', async (_label, channel, args, label) => {
    const t = setup();
    for (const outcome of ['success', 'exception'] as const) {
      const calls = t.pending.mock.calls.length;
      const running = t.call(channel, args);
      await vi.waitFor(() => expect(t.pending).toHaveBeenCalledTimes(calls + 1));
      expect(t.activeOps.getActiveOperations()).toEqual([expect.stringMatching(label)]);
      if (outcome === 'success') t.settle().resolve(report);
      else t.settle().reject(new Error('falhou'));
      await running;
      expect(t.activeOps.getActiveOperations()).toEqual([]);
    }
  });

  it('duas reversões simultâneas geram um só aviso, que dura até a última terminar', async () => {
    const reg = new ActiveOperationsRegistry();
    const done: Array<() => void> = [];
    const runs = [1, 2].map(() => reg.track('Reversão de otimizações', () => new Promise<void>((r) => done.push(r))));
    expect(reg.getActiveOperations()).toEqual(['Reversão de otimizações']);
    done[0]!();
    await runs[0];
    expect(reg.hasActiveOperations()).toBe(true);
    done[1]!();
    await runs[1];
    expect(reg.hasActiveOperations()).toBe(false);
    await expect(reg.track('X', () => { throw new Error('síncrono'); })).rejects.toThrow('síncrono');
    expect(reg.hasActiveOperations()).toBe(false);
  });

  it('preparar a prévia da limpeza não gera aviso', async () => {
    const t = setup();
    const running = t.call(IPC_INVOKE.cleanupExecute, { categories: ['user-temp'], confirmed: true });
    await vi.waitFor(() => expect(t.pending).toHaveBeenCalled());
    expect(t.activeOps.getActiveOperations()).toEqual([]);
    t.settle().resolve(report);
    await running;
  });

  it('o processo principal usa o mesmo registro no IPC e no fluxo de saída', () => {
    const main = readFileSync('src/main/main.ts', 'utf8');
    expect(main.match(/new ActiveOperationsRegistry\(\)/g)).toHaveLength(1);
    expect(main).toMatch(/registerIpcHandlers\(\{\s*activeOps,/);
    expect(main.indexOf('new ActiveOperationsRegistry()')).toBeLessThan(main.indexOf('registerIpcHandlers({'));
    expect(main).toContain('getActiveOperations: () => activeOps.getActiveOperations()');
  });
});

describe('v3.0.3 Etapa 4 — testes sem o disco real', () => {
  it('todo CleanupManager criado nos testes recebe uma consulta de disco simulada', () => {
    const offenders: string[] = [];
    for (const file of readdirSync('tests').filter((f) => f.endsWith('.test.ts') && !f.startsWith('staging-acl'))) {
      const src = readFileSync(join('tests', file), 'utf8');
      for (const m of src.matchAll(/new CleanupManager\(/g)) {
        const call = src.slice(m.index, src.indexOf(';', m.index));
        if (!/simulatedFixedVolume|driveType|resolver|currentMeta/i.test(call)) {
          offenders.push(`${file}:${src.slice(0, m.index).split('\n').length}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
