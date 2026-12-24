import { afterEach, describe, expect, it, vi } from 'vitest';

const runBinaryMock = vi.hoisted(() => vi.fn());

vi.mock('@core/security/exec', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@core/security/exec')>();
  return {
    ...actual,
    runBinary: runBinaryMock
  };
});

import {
  evaluateProcessProtection,
  ProcessManager
} from '@core/processes/process-manager';
import { ExecError } from '@core/security/exec';
import { processTerminateArgsSchema } from '@shared/schemas/ipc';

afterEach(() => {
  runBinaryMock.mockReset();
});

describe('Etapa 4 — Processes (parse PowerShell, erros/timeouts, encerramento e validação IPC)', () => {
  it('interpreta saída JSON sanitizada do PowerShell processes-list e classifica processos protegidos', async () => {
    runBinaryMock.mockResolvedValueOnce({
      exitCode: 0,
      stdout: JSON.stringify({
        processes: [
          {
            pid: 4,
            name: 'System',
            executablePath: null,
            company: 'Microsoft Corporation',
            description: 'NT Kernel',
            cpuSeconds: 120.5,
            workingSetBytes: 4096,
            status: 'Running'
          },
          {
            pid: 4120,
            name: 'MsMpEng',
            executablePath: 'C:\\ProgramData\\Microsoft\\Windows Defender\\MsMpEng.exe',
            company: 'Microsoft Corporation',
            description: 'Antimalware Service Executable',
            cpuSeconds: 18.2,
            workingSetBytes: 150_000_000,
            status: 'Running'
          },
          {
            pid: 9876,
            name: 'notepad',
            executablePath: 'C:\\Windows\\System32\\notepad.exe',
            company: 'Microsoft Corporation',
            description: 'Bloco de Notas',
            cpuSeconds: 0.4,
            workingSetBytes: 12_000_000,
            status: 'Running'
          }
        ]
      }),
      stderr: ''
    });

    const mgr = new ProcessManager();
    const list = await mgr.list(100);
    expect(list).toHaveLength(3);
    expect(list[0]?.protected).toBe(true);
    expect(list[1]?.protected).toBe(true);
    expect(list[2]?.protected).toBe(false);
  });

  it('propaga ExecError claro para JSON malformado, saída vazia, exitCode != 0 e timeout em processes-list', async () => {
    const mgr = new ProcessManager();

    runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: '{processes: [invalido', stderr: '' });
    await expect(mgr.list()).rejects.toMatchObject({ code: 'SCRIPT_BAD_OUTPUT' });

    runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: '   ', stderr: '' });
    await expect(mgr.list()).rejects.toMatchObject({ code: 'SCRIPT_BAD_OUTPUT' });

    runBinaryMock.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: 'Acesso negado' });
    await expect(mgr.list()).rejects.toMatchObject({ code: 'SCRIPT_FAILED' });

    runBinaryMock.mockRejectedValueOnce(new ExecError('TIMEOUT', 'Tempo limite excedido'));
    await expect(mgr.list()).rejects.toMatchObject({ code: 'TIMEOUT' });
  });

  it('bloqueia encerramento de processos protegidos/próprio PID e trata sucesso ou falha do taskkill', async () => {
    const mgr = new ProcessManager();

    expect(evaluateProcessProtection('notepad', process.pid, process.pid).protected).toBe(true);
    await expect(mgr.terminate(4, 'System')).rejects.toThrow(/PROCESS_PROTECTED/);
    await expect(mgr.terminate(5000, 'LSASS')).rejects.toThrow(/PROCESS_PROTECTED/);
    await expect(mgr.terminate(process.pid, 'node')).rejects.toThrow(/PROCESS_PROTECTED/);

    const liveNotepad = JSON.stringify({
      pid: 9876,
      name: 'notepad',
      executablePath: 'C:\\Windows\\System32\\notepad.exe',
      startTimeIso: '2026-12-24T12:00:00.000Z'
    });

    runBinaryMock
      .mockResolvedValueOnce({ exitCode: 0, stdout: liveNotepad, stderr: '' })
      .mockResolvedValueOnce({ exitCode: 0, stdout: 'SUCCESS', stderr: '' });
    const ok = await mgr.terminate(9876, 'notepad');
    expect(ok.terminated).toBe(true);
    expect(ok.message).toContain('9876');

    runBinaryMock
      .mockResolvedValueOnce({ exitCode: 0, stdout: liveNotepad, stderr: '' })
      .mockResolvedValueOnce({ exitCode: 128, stdout: '', stderr: 'ERRO: O processo não foi encontrado.' });
    await expect(mgr.terminate(9876, 'notepad')).rejects.toThrow(/não foi encontrado/);

    runBinaryMock
      .mockResolvedValueOnce({ exitCode: 0, stdout: liveNotepad, stderr: '' })
      .mockResolvedValueOnce({ exitCode: 5, stdout: '', stderr: '' });
    await expect(mgr.terminate(9876, 'notepad')).rejects.toThrow(/código 5/);
  });

  it('valida argumentos IPC de encerramento de processo (PID >= 5, inteiro, confirmed: true, strict)', () => {
    expect(processTerminateArgsSchema.safeParse({ pid: 1234, name: 'notepad', confirmed: true }).success).toBe(true);
    expect(processTerminateArgsSchema.safeParse({ pid: 4, name: 'System', confirmed: true }).success).toBe(false);
    expect(processTerminateArgsSchema.safeParse({ pid: 12.5, name: 'notepad', confirmed: true }).success).toBe(false);
    expect(processTerminateArgsSchema.safeParse({ pid: 1234, name: 'notepad', confirmed: false }).success).toBe(false);
    expect(processTerminateArgsSchema.safeParse({ pid: 1234, name: '', confirmed: true }).success).toBe(false);
    expect(
      processTerminateArgsSchema.safeParse({ pid: 1234, name: 'notepad', confirmed: true, force: true }).success
    ).toBe(false);
  });
});
