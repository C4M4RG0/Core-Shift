import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  dialog: { showMessageBoxSync: vi.fn() }
}));
import { CoreDatabase } from '@core/storage/database';
import {
  SystemMaintenanceService,
  type MaintenanceExecutor
} from '@core/tools/maintenance-service';
import { confirmCloseDuringMaintenance } from '@main/windows/close-guard';
import { IPC_INVOKE } from '@shared/constants/ipc-channels';
import * as schemas from '@shared/schemas/ipc';
import type { MaintenanceRunHistoryRecord } from '@shared/types/maintenance';
import type { SystemInfo } from '@shared/types/system';

const tempDirs: string[] = [];

function makeDb(): CoreDatabase {
  const dir = mkdtempSync(join(tmpdir(), 'coreshift-e4-v213-'));
  tempDirs.push(dir);
  return new CoreDatabase(join(dir, 'test.sqlite'));
}

const fakeSystemInfo = {
  os: { userIsAdmin: true },
  volumes: [{ letter: 'C:', fileSystem: 'NTFS', sizeBytes: 500_000_000_000, freeBytes: 200_000_000_000 }]
} as unknown as SystemInfo;

function makeMaintenanceService(db: CoreDatabase, executor: MaintenanceExecutor): SystemMaintenanceService {
  return new SystemMaintenanceService(
    { getSystemInfo: async () => fakeSystemInfo },
    { flushDns: async () => ({ ok: true, message: 'Cache DNS limpo.', executedAt: Date.now() }) },
    {
      scan: async () => ({
        scanId: 's1',
        scannedAt: Date.now(),
        categories: [],
        totalReclaimableBytes: 0,
        totalFiles: 0
      }),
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
    executor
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

describe('v2.1.3 Etapa 4 — Histórico da manutenção visível e aviso honesto ao fechar', () => {
  it('canal IPC maintenance:history validado com Zod recusa argumentos inválidos e oculta volume completo e usuário', async () => {
    expect((IPC_INVOKE as Record<string, string>).maintenanceHistory).toBe('maintenance:history');
    const schema = (schemas as Record<string, unknown>).maintenanceHistoryArgsSchema as {
      safeParse: (v: unknown) => { success: boolean };
    };
    expect(schema).toBeDefined();
    expect(schema.safeParse(undefined).success).toBe(true);
    expect(schema.safeParse({ limit: 50 }).success).toBe(true);
    expect(schema.safeParse({ limit: 0 }).success).toBe(false);
    expect(schema.safeParse({ limit: 500 }).success).toBe(false);
    expect(schema.safeParse({ limit: 10, extra: 'nope' }).success).toBe(false);

    const db = makeDb();
    db.recordMaintenanceRunStart({
      id: 'mrun-priv-1',
      runId: 'maint-run-1',
      opId: 'dism-restore',
      title: 'Reparar imagem do Windows (DISM /RestoreHealth)',
      command: 'DISM /Online /Cleanup-Image /RestoreHealth',
      targetDrive: 'C:',
      volumeIdShort: '\\\\?\\Volume{12345678-aaaa-bbbb-cccc-1234567890ab}\\',
      isAdmin: true,
      startedAt: 1700000000000
    });
    db.updateMaintenanceRunFinish('mrun-priv-1', {
      status: 'failed',
      exitCode: 1,
      terminationReason: 'native-exit-code',
      durationMs: 4200,
      summary: 'Erro em C:\\Users\\MariaSecret\\AppData\\Local\\Temp no volume \\\\?\\Volume{12345678-aaaa-bbbb-cccc-1234567890ab}\\',
      error: 'Falha ao acessar C:\\Users\\MariaSecret\\file.tmp',
      finishedAt: 1700000004200
    });

    const svc = makeMaintenanceService(db, {
      async runCommand() {
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      async createRestorePoint() {
        return { status: 'created', message: 'OK' };
      }
    });

    const list = (svc as unknown as { listHistory: (limit?: number) => MaintenanceRunHistoryRecord[] }).listHistory(20);
    expect(list).toHaveLength(1);
    const serialized = JSON.stringify(list);
    expect(serialized).not.toContain('MariaSecret');
    expect(serialized).not.toContain('12345678-aaaa-bbbb-cccc-1234567890ab');
    expect(list[0]?.volumeIdShort).toBe('vol-12345678');

    // Execução de manutenção não duplica entrada no histórico geral (operations)
    await svc.startMaintenance({
      operations: ['flush-dns'],
      createRestorePoint: false,
      tempScopes: [],
      confirmed: true
    });
    await svc.waitForIdle();
    expect(db.listOperations(50)).toHaveLength(0);
    expect((svc as unknown as { listHistory: (limit?: number) => MaintenanceRunHistoryRecord[] }).listHistory(20).length).toBeGreaterThanOrEqual(2);
    db.close();
  });

  it('seção "Manutenção do sistema" no Histórico renderiza estado vazio, execução completa e execução interrompida agrupadas por runId', async () => {
    const mod = await import('@renderer/components/history/MaintenanceHistorySection');
    const MaintenanceHistorySection = mod.MaintenanceHistorySection;
    const React = await import('react');

    // Estado vazio
    const emptyHtml = renderToStaticMarkup(React.createElement(MaintenanceHistorySection, { runs: [] }));
    expect(emptyHtml).toContain('Manutenção do sistema');
    expect(emptyHtml).toMatch(/Nenhuma execução de manutenção/i);

    // Execução completa + interrompida (unknown-result)
    const sampleRuns: MaintenanceRunHistoryRecord[] = [
      {
        id: 'row-1',
        runId: 'run-complete',
        opId: 'dism-restore',
        title: 'Reparar imagem do Windows (DISM /RestoreHealth)',
        command: 'DISM /Online /Cleanup-Image /RestoreHealth',
        targetDrive: 'C:',
        volumeIdShort: 'vol-12345678',
        isAdmin: true,
        status: 'success',
        exitCode: 0,
        terminationReason: 'completed',
        durationMs: 12500,
        summary: 'Repositório de componentes reparado com sucesso.',
        error: null,
        startedAt: 1700000100000,
        finishedAt: 1700000112500
      },
      {
        id: 'row-2',
        runId: 'run-interrupted',
        opId: 'sfc-scan',
        title: 'Reparar arquivos do sistema (sfc /scannow)',
        command: 'sfc /scannow',
        targetDrive: 'C:',
        volumeIdShort: 'vol-12345678',
        isAdmin: true,
        status: 'unknown-result',
        exitCode: null,
        terminationReason: null,
        durationMs: null,
        summary: 'Resultado desconhecido: o CoreShift foi encerrado antes da conclusão desta operação.',
        error: null,
        startedAt: 1700000200000,
        finishedAt: null
      }
    ];

    const html = renderToStaticMarkup(React.createElement(MaintenanceHistorySection, { runs: sampleRuns }));
    expect(html).toContain('Reparar imagem do Windows (DISM /RestoreHealth)');
    expect(html).toContain('Reparar arquivos do sistema (sfc /scannow)');
    expect(html).toContain('Resultado desconhecido');
    expect(html).toContain('Código: 0');
    expect(html).toMatch(/12[.,]5\s*s/);
    expect(html).toMatch(/Concluíd/i);
  });

  it('SystemMaintenanceTab exibe aviso dispensável com link para o Histórico quando há Resultado desconhecido e nunca repete a operação automaticamente', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/renderer/components/SystemMaintenanceTab.tsx'), 'utf8');
    expect(src).toContain('unknown-result');
    expect(src).toContain('Abrir Histórico');
    expect(src).toContain('Dispensar');
    expect(src).toContain("setRoute('history')");
    expect(src).toMatch(/nenhuma operação é repetida automaticamente|não repete automaticamente/i);
  });

  it('aviso ao fechar é honesto: não afirma que fechar "não interrompe", alerta que pode interromper ou continuar em segundo plano e recomenda aguardar', () => {
    const showBox = vi.fn().mockReturnValue(0);
    expect(confirmCloseDuringMaintenance(null, () => true, showBox)).toBe(false);
    const opts = showBox.mock.calls[0]?.[0] as { detail?: string };
    expect(opts.detail).not.toMatch(/não interrompe/i);
    expect(opts.detail).toMatch(/pode interromper/i);
    expect(opts.detail).toMatch(/segundo plano/i);
    expect(opts.detail).toMatch(/resultado.*não será registrado/i);
    expect(opts.detail).toMatch(/recomendado.*aguardar|esperar/i);
  });
});
