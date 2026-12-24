import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { CoreDatabase } from '@core/storage/database';
import {
  SystemMaintenanceService,
  type MaintenanceExecutor
} from '@core/tools/maintenance-service';
import type { MaintenanceQueueState } from '@shared/types/maintenance';
import type { SystemInfo } from '@shared/types/system';
import { SystemMaintenanceTab } from '../src/renderer/components/SystemMaintenanceTab';

const tempDirs: string[] = [];

function makeDb(): CoreDatabase {
  const dir = mkdtempSync(join(tmpdir(), 'coreshift-maint-e1-'));
  tempDirs.push(dir);
  return new CoreDatabase(join(dir, 'test.sqlite'));
}

const fakeSystemInfo = {
  os: { userIsAdmin: true },
  volumes: [{ letter: 'C:', fileSystem: 'NTFS', sizeBytes: 500_000_000_000, freeBytes: 200_000_000_000 }]
} as unknown as SystemInfo;

function makeService(
  db: CoreDatabase,
  executor: MaintenanceExecutor,
  onQueueChanged?: (state: MaintenanceQueueState) => void
): SystemMaintenanceService {
  return new SystemMaintenanceService(
    { getSystemInfo: async () => fakeSystemInfo },
    { flushDns: async () => ({ ok: true, message: 'Cache DNS limpo.', executedAt: Date.now() }) },
    {
      scan: async () => ({
        scanId: 'scan-1',
        scannedAt: Date.now(),
        categories: [],
        totalReclaimableBytes: 0,
        totalFiles: 0
      }),
      preparePlan: async () => ({
        planId: 'plan-1',
        scanId: 'scan-1',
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
        planId: 'plan-1',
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
    onQueueChanged
  );
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('v2.1.2 Etapa 1 — Fila de manutenção: SFC pós-DISM e reserva síncrona da fila', () => {
  it.each([
    {
      label: 'código de erro do DISM (exitCode 1)',
      dismBehavior: async () => ({ exitCode: 1, stdout: '', stderr: 'Erro genérico do DISM' })
    },
    {
      label: 'TIMEOUT (rejeição do executor)',
      dismBehavior: async () => {
        throw new Error('TIMEOUT: processo dism encerrado após 120000ms');
      }
    },
    {
      label: 'exceção comum do executor',
      dismBehavior: async () => {
        throw new Error('spawn EPERM');
      }
    },
    {
      label: 'acesso negado (exitCode 740)',
      dismBehavior: async () => ({ exitCode: 740, stdout: '', stderr: 'Erro 740: elevação necessária' })
    }
  ])('deixa SFC em awaiting-decision e nunca chama sfc quando DISM falha por $label', async ({ dismBehavior }) => {
    const db = makeDb();
    const calls: string[] = [];

    const executor: MaintenanceExecutor = {
      async runCommand(binary, args) {
        calls.push(`${binary} ${args.join(' ')}`);
        if (binary === 'dism') {
          return dismBehavior();
        }
        return { exitCode: 0, stdout: 'OK', stderr: '' };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    };

    const svc = makeService(db, executor);
    await svc.startMaintenance({
      operations: ['sfc-scan', 'dism-restore'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svc.waitForIdle();

    const state = svc.getQueueState();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/^dism\b/i);
    expect(calls.some((c) => c.startsWith('sfc'))).toBe(false);
    expect(state.items[0]?.id).toBe('dism-restore');
    expect(state.items[0]?.status).toBe('failed');
    expect(state.items[1]?.id).toBe('sfc-scan');
    expect(state.items[1]?.status).toBe('awaiting-decision');
    db.close();
  });

  it('executa SFC normalmente quando DISM tem sucesso explícito e quando SFC é executado isolado', async () => {
    const db = makeDb();
    const calls: string[] = [];

    const executor: MaintenanceExecutor = {
      async runCommand(binary, args) {
        calls.push(`${binary} ${args.join(' ')}`);
        return {
          exitCode: 0,
          stdout:
            binary === 'sfc'
              ? 'A Proteção de Recursos do Windows não encontrou nenhuma violação de integridade.'
              : 'Operação concluída com êxito.',
          stderr: ''
        };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    };

    const svc = makeService(db, executor);
    await svc.startMaintenance({
      operations: ['sfc-scan', 'dism-restore'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svc.waitForIdle();

    expect(calls).toEqual([
      'dism /Online /Cleanup-Image /RestoreHealth',
      'sfc /scannow'
    ]);
    expect(svc.getQueueState().items.map((i) => i.status)).toEqual(['success', 'success']);

    // SFC isolado continua disponível
    calls.length = 0;
    await svc.startMaintenance({
      operations: ['sfc-scan'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svc.waitForIdle();

    expect(calls).toEqual(['sfc /scannow']);
    expect(svc.getQueueState().items[0]?.status).toBe('success');
    db.close();
  });

  it('reserva a fila de forma síncrona durante criação do ponto de restauração, recusa pedido simultâneo com MAINTENANCE_ALREADY_RUNNING e executa chkdsk /f uma única vez', async () => {
    const db = makeDb();
    let resolveRestorePoint!: (res: { status: 'created'; message: string }) => void;
    const restorePointPromise = new Promise<{ status: 'created'; message: string }>((resolve) => {
      resolveRestorePoint = resolve;
    });

    const commands: string[] = [];
    const emittedStates: MaintenanceQueueState[] = [];
    let restorePointCalls = 0;

    const executor: MaintenanceExecutor = {
      async runCommand(binary, args) {
        commands.push(`${binary} ${args.join(' ')}`);
        return {
          exitCode: 0,
          stdout: 'A Proteção de Recursos do Windows não encontrou nenhuma violação de integridade.',
          stderr: ''
        };
      },
      async createRestorePoint() {
        restorePointCalls += 1;
        return restorePointPromise;
      }
    };

    const svc = makeService(db, executor, (s) => emittedStates.push(s));

    // Dois pedidos simultâneos enquanto createRestorePoint está pendente
    const firstPromise = svc.startMaintenance({
      operations: ['chkdsk-fix'],
      createRestorePoint: true,
      tempScopes: [],
      confirmed: true,
      confirmChkdskFix: true
    });

    // Estado imediato durante criação do ponto de restauração
    const midState = svc.getQueueState();
    expect(midState.running).toBe(true);
    expect(midState.restorePoint.status).toBe('creating');

    await expect(
      svc.startMaintenance({
        operations: ['chkdsk-fix'],
        createRestorePoint: true,
        tempScopes: [],
        confirmed: true,
        confirmChkdskFix: true
      })
    ).rejects.toThrow(/MAINTENANCE_ALREADY_RUNNING/);

    resolveRestorePoint({ status: 'created', message: 'Ponto criado.' });
    await firstPromise;
    await svc.waitForIdle();

    expect(restorePointCalls).toBe(1);
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatch(/^chkdsk\b/i);
    expect(emittedStates.some((s) => s.running && s.restorePoint.status === 'creating')).toBe(true);
    expect(svc.getQueueState().running).toBe(false);
    db.close();
  });

  it('libera a fila para aceitar novos pedidos após falha ou exceção ao criar ponto de restauração', async () => {
    const db = makeDb();
    let attempt = 0;
    const commands: string[] = [];

    const executor: MaintenanceExecutor = {
      async runCommand(binary, args) {
        commands.push(`${binary} ${args.join(' ')}`);
        return {
          exitCode: 0,
          stdout: 'A Proteção de Recursos do Windows não encontrou nenhuma violação de integridade.',
          stderr: ''
        };
      },
      async createRestorePoint() {
        attempt += 1;
        if (attempt === 1) {
          throw new Error('Falha inesperada no Checkpoint-Computer');
        }
        return { status: 'failed', message: 'Serviço VSS indisponível.' };
      }
    };

    const svc = makeService(db, executor);

    // 1ª tentativa: exceção em createRestorePoint não deve travar a fila
    const stateAfterThrow = await svc.startMaintenance({
      operations: ['flush-dns'],
      createRestorePoint: true,
      tempScopes: [],
      confirmed: true
    });
    expect(stateAfterThrow.running).toBe(false);
    expect(stateAfterThrow.restorePoint.status).toBe('failed');
    expect(stateAfterThrow.restorePoint.message).toContain('Checkpoint-Computer');
    expect(svc.getQueueState().running).toBe(false);

    // 2ª tentativa: retorno status='failed' sem continueIfRestorePointFails também libera a fila
    const stateAfterFailed = await svc.startMaintenance({
      operations: ['flush-dns'],
      createRestorePoint: true,
      tempScopes: [],
      confirmed: true
    });
    expect(stateAfterFailed.running).toBe(false);
    expect(stateAfterFailed.restorePoint.status).toBe('failed');

    // 3ª tentativa: fila aceita novo pedido normalmente
    await svc.startMaintenance({
      operations: ['sfc-scan'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svc.waitForIdle();

    expect(commands).toEqual(['sfc /scannow']);
    expect(svc.getQueueState().running).toBe(false);
    expect(svc.getQueueState().items[0]?.status).toBe('success');
    db.close();
  });

  it('interface exibe estado de criação do ponto de restauração e mantém botões de execução desabilitados', () => {
    const creatingQueue: MaintenanceQueueState = {
      runId: 'maint-rp-creating',
      running: true,
      stopAfterCurrent: false,
      startedAt: Date.now(),
      finishedAt: null,
      restorePoint: {
        status: 'creating',
        message: 'Criando ponto de restauração do Windows…'
      },
      items: [
        {
          id: 'dism-restore',
          title: 'Reparar imagem do Windows (DISM /RestoreHealth)',
          status: 'queued',
          progressPct: null,
          startedAt: null,
          finishedAt: null,
          durationMs: null,
          exitCode: null,
          summary: 'Aguardando criação do ponto de restauração.',
          outputExcerpt: null,
          error: null
        }
      ]
    };

    const html = renderToStaticMarkup(
      React.createElement(SystemMaintenanceTab, { initialQueue: creatingQueue })
    );

    expect(html).toContain('Criando ponto de restauração');
    // Botões de iniciar execução permanecem desabilitados durante a criação do ponto de restauração
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[^<]*Revisar e executar/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[^<]*Selecionar verificação e reparo/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[\s\S]*?Executar individualmente/);
  });
});
