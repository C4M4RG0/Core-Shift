import { afterEach, describe, expect, it, vi } from 'vitest';

const runBinaryMock = vi.hoisted(() => vi.fn());

vi.mock('@core/security/exec', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@core/security/exec')>();
  return {
    ...actual,
    runBinary: runBinaryMock
  };
});

import { ExecError } from '@core/security/exec';
import {
  evaluateServiceProtection,
  ServiceManager
} from '@core/services/service-manager';
import { CoreDatabase } from '@core/storage/database';
import { serviceControlArgsSchema } from '@shared/schemas/ipc';

afterEach(() => {
  runBinaryMock.mockReset();
});

describe('Etapa 4 — Services (parse PowerShell, erros/timeouts, ações sc.exe e validação IPC)', () => {
  it('interpreta saída JSON sanitizada do PowerShell services-list e marca serviços críticos/segurança', async () => {
    runBinaryMock.mockResolvedValueOnce({
      exitCode: 0,
      stdout: JSON.stringify({
        services: [
          {
            name: 'WinDefend',
            displayName: 'Microsoft Defender Antivirus Service',
            state: 'Running',
            startMode: 'Auto',
            pathName: 'C:\\ProgramData\\Microsoft\\Windows Defender\\MsMpEng.exe',
            description: 'Antivírus',
            dependencies: ['RpcSs']
          },
          {
            name: 'cbdhsvc_4f9a1',
            displayName: 'Clipboard User Service',
            state: 'Running',
            startMode: 'Manual',
            pathName: null,
            description: null,
            dependencies: []
          },
          {
            name: 'Spooler',
            displayName: 'Spooler de Impressão',
            state: 'Running',
            startMode: 'Auto',
            pathName: 'C:\\Windows\\System32\\spoolsv.exe',
            description: 'Fila de impressão',
            dependencies: ['RPCSS']
          }
        ]
      }),
      stderr: ''
    });

    const mgr = new ServiceManager();
    const list = await mgr.list();
    expect(list).toHaveLength(3);
    expect(list[0]?.protected).toBe(true);
    expect(list[1]?.protected).toBe(true);
    expect(list[2]?.protected).toBe(false);
    expect(evaluateServiceProtection('WdNisDrv').protected).toBe(true);
  });

  it('propaga ExecError claro para JSON malformado, saída vazia, exitCode != 0 e timeout em services-list', async () => {
    const mgr = new ServiceManager();

    runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: '{services: quebrado', stderr: '' });
    await expect(mgr.list()).rejects.toMatchObject({ code: 'SCRIPT_BAD_OUTPUT' });

    runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' });
    await expect(mgr.list()).rejects.toMatchObject({ code: 'SCRIPT_BAD_OUTPUT' });

    runBinaryMock.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: 'Erro WMI' });
    await expect(mgr.list()).rejects.toMatchObject({ code: 'SCRIPT_FAILED' });

    runBinaryMock.mockRejectedValueOnce(new ExecError('TIMEOUT', 'Tempo limite excedido'));
    await expect(mgr.list()).rejects.toMatchObject({ code: 'TIMEOUT' });
  });

  it('valida nome do serviço, protege críticos (permitindo apenas start), executa ações sc.exe e reporta erro ao usuário', async () => {
    const mgr = new ServiceManager(undefined, async () => ({
      services: [
        {
          name: 'Spooler',
          displayName: 'Print Spooler',
          state: 'Running',
          startMode: 'Auto',
          pathName: 'C:\\Windows\\System32\\spoolsv.exe',
          description: null,
          dependencies: []
        }
      ],
      servicesStatus: 'ok' as const, antivirusStatus: 'ok' as const, antivirusProducts: []
    }), undefined, new CoreDatabase(':memory:'));

    // Nome inválido com injeção
    await expect(mgr.control('Spooler & calc', 'stop')).rejects.toThrow(/Nome de serviço inválido/);

    // Serviço protegido: bloqueia stop/disable, permite start
    await expect(mgr.control('mpssvc', 'stop')).rejects.toThrow(/SERVICE_PROTECTED/);
    await expect(mgr.control('wuauserv', 'set-disabled')).rejects.toThrow(/SERVICE_PROTECTED/);

    runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: 'START_PENDING', stderr: '' });
    const startProt = await mgr.control('WinDefend', 'start');
    expect(startProt.ok).toBe(true);

    // restart chama sc stop -> sc query (STOPPED) -> sc start -> sc query (RUNNING)
    runBinaryMock
      .mockResolvedValueOnce({ exitCode: 0, stdout: 'STOP_PENDING', stderr: '' })
      .mockResolvedValueOnce({ exitCode: 0, stdout: '        STATE              : 1  STOPPED\r\n', stderr: '' })
      .mockResolvedValueOnce({ exitCode: 0, stdout: 'START_PENDING', stderr: '' })
      .mockResolvedValueOnce({ exitCode: 0, stdout: '        STATE              : 4  RUNNING\r\n', stderr: '' });
    const restarted = await mgr.control('Spooler', 'restart');
    expect(restarted.ok).toBe(true);
    expect(runBinaryMock).toHaveBeenCalledWith('sc', ['stop', 'Spooler'], { timeoutMs: 10000, encoding: 'oem' });
    expect(runBinaryMock).toHaveBeenCalledWith('sc', ['start', 'Spooler'], { timeoutMs: 10000, encoding: 'oem' });

    // Alteração de modo de inicialização (consulta sc qc antes + sc config)
    runBinaryMock
      .mockResolvedValueOnce({ exitCode: 0, stdout: '        START_TYPE         : 2   AUTO_START\r\n', stderr: '' })
      .mockResolvedValueOnce({ exitCode: 0, stdout: '[SC] ChangeServiceConfig SUCCESS', stderr: '' });
    await mgr.control('Spooler', 'set-manual');
    expect(runBinaryMock).toHaveBeenLastCalledWith('sc', ['config', 'Spooler', 'start=', 'demand'], {
      timeoutMs: 10000,
      encoding: 'oem'
    });

    // Falha sc.exe sem stdout/stderr devolve mensagem orientativa sobre privilégios
    runBinaryMock
      .mockResolvedValueOnce({ exitCode: 0, stdout: '        START_TYPE         : 3   DEMAND_START\r\n', stderr: '' })
      .mockResolvedValueOnce({ exitCode: 5, stdout: '', stderr: '' });
    await expect(mgr.control('Spooler', 'set-disabled')).rejects.toThrow(/privilégios administrativos/);

    // Falha sc.exe com saída explícita devolve a saída ao usuário
    runBinaryMock.mockResolvedValueOnce({ exitCode: 1060, stdout: '[SC] OpenService FAILED 1060', stderr: '' });
    await expect(mgr.control('Spooler', 'stop')).rejects.toThrow(/1060/);
  });

  it('valida argumentos IPC de controle de serviço (regex de nome, ação válida, confirmed: true, strict)', () => {
    expect(serviceControlArgsSchema.safeParse({ name: 'Spooler', action: 'set-manual', confirmed: true }).success).toBe(true);
    expect(serviceControlArgsSchema.safeParse({ name: 'svc; whoami', action: 'stop', confirmed: true }).success).toBe(false);
    expect(serviceControlArgsSchema.safeParse({ name: 'Spooler', action: 'delete', confirmed: true }).success).toBe(false);
    expect(serviceControlArgsSchema.safeParse({ name: 'Spooler', action: 'stop', confirmed: false }).success).toBe(false);
    expect(
      serviceControlArgsSchema.safeParse({ name: 'Spooler', action: 'stop', confirmed: true, extra: 1 }).success
    ).toBe(false);
  });
});
