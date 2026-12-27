import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseScState, ServiceManager } from '@core/services/service-manager';
import { CoreDatabase } from '@core/storage/database';
import { WINDOWS_CLI_OUTPUTS } from './fixtures/windows-cli-outputs';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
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

describe('v3.0.1 Etapa 5 — Serviços em PT-BR/EN-US, proteção de antivírus no processo principal e modo original preservado', () => {
  it('parseScState e restart funcionam tanto em PT-BR (ESTADO : 1 STOPPED / 4 RUNNING) quanto em EN-US', async () => {
    expect(parseScState(WINDOWS_CLI_OUTPUTS.sc.queryStopped.ptBR)).toBe('STOPPED');
    expect(parseScState(WINDOWS_CLI_OUTPUTS.sc.queryRunning.ptBR)).toBe('RUNNING');
    expect(parseScState(WINDOWS_CLI_OUTPUTS.sc.queryStopped.enUS)).toBe('STOPPED');
    expect(parseScState(WINDOWS_CLI_OUTPUTS.sc.queryRunning.enUS)).toBe('RUNNING');

    for (const locale of ['ptBR', 'enUS'] as const) {
      let queryIdx = 0;
      const seq = [
        WINDOWS_CLI_OUTPUTS.sc.queryStopPending[locale],
        WINDOWS_CLI_OUTPUTS.sc.queryStopped[locale],
        WINDOWS_CLI_OUTPUTS.sc.queryRunning[locale]
      ];
      const scCalls: string[][] = [];

      const mgr = new ServiceManager(
        undefined,
        async () => ({
          services: [
            {
              name: 'Spooler',
              displayName: 'Spooler de Impressão',
              state: 'Running',
              startMode: 'Auto',
              pathName: 'C:\\Windows\\System32\\spoolsv.exe',
              description: null,
              dependencies: []
            }
          ],
          servicesStatus: 'ok' as const, antivirusStatus: 'ok' as const, antivirusProducts: []
        }),
        async (_bin, args) => {
          scCalls.push([...args]);
          if (args[0] === 'query') {
            const out = seq[Math.min(queryIdx, seq.length - 1)]!;
            queryIdx += 1;
            return { exitCode: 0, stdout: out, stderr: '', durationMs: 1 };
          }
          return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
        },
        undefined,
        async () => {},
        { pollIntervalMs: 1, stateTimeoutMs: 25 }
      );

      const res = await mgr.control('Spooler', 'restart');
      expect(res.ok).toBe(true);
      expect(scCalls.some((c) => c[0] === 'start')).toBe(true);
    }
  });

  it('restart: se a confirmação de parada falhar após stop aceito, consulta de novo, tenta religar o serviço e informa o estado final', async () => {
    const scCalls: string[][] = [];
    let startedAfterTimeout = false;

    const mgr = new ServiceManager(
      undefined,
      async () => ({
        services: [
          {
            name: 'Spooler',
            displayName: 'Spooler',
            state: 'Running',
            startMode: 'Auto',
            pathName: 'C:\\Windows\\System32\\spoolsv.exe',
            description: null,
            dependencies: []
          }
        ],
        servicesStatus: 'ok' as const, antivirusStatus: 'ok' as const, antivirusProducts: []
      }),
      async (_bin, args) => {
        scCalls.push([...args]);
        if (args[0] === 'start') {
          startedAfterTimeout = true;
          return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
        }
        if (args[0] === 'query') {
          // Fica em STOP_PENDING durante a espera de parada; depois que start é tentado, volta a RUNNING
          const out = startedAfterTimeout
            ? WINDOWS_CLI_OUTPUTS.sc.queryRunning.ptBR
            : WINDOWS_CLI_OUTPUTS.sc.queryStopPending.ptBR;
          return { exitCode: 0, stdout: out, stderr: '', durationMs: 1 };
        }
        return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
      },
      undefined,
      async () => {},
      { pollIntervalMs: 1, stateTimeoutMs: 15 }
    );

    await expect(mgr.control('Spooler', 'restart')).rejects.toThrow(/estado final.*RUNNING|religad/i);
    expect(scCalls.some((c) => c[0] === 'start')).toBe(true);
  });

  it('proteção de antivírus de terceiros recusa parada/desativação mesmo em chamada direta ao canal (sem list() prévio) e falha fechada se consulta falhar', async () => {
    const scCalls: string[][] = [];
    const mgrAv = new ServiceManager(
      undefined,
      async () => ({
        services: [
          {
            name: 'avp_core',
            displayName: 'Kaspersky Endpoint Security',
            state: 'Running',
            startMode: 'Auto',
            pathName: '"C:\\Program Files\\Kaspersky Lab\\avp.exe"',
            description: null,
            dependencies: []
          }
        ],
        servicesStatus: 'ok' as const, antivirusStatus: 'ok' as const, antivirusProducts: [
          {
            displayName: 'Kaspersky Endpoint Security',
            pathToSignedProductExe: 'C:\\Program Files\\Kaspersky Lab\\avp.exe'
          }
        ]
      }),
      async (_bin, args) => {
        scCalls.push([...args]);
        return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
      }
    );

    // Chamada direta a control() SEM chamar list() antes -> deve recusar!
    await expect(mgrAv.control('avp_core', 'stop')).rejects.toThrow(/SERVICE_PROTECTED/i);
    await expect(mgrAv.control('avp_core', 'set-disabled')).rejects.toThrow(/SERVICE_PROTECTED/i);
    expect(scCalls).toHaveLength(0);

    // Fail-closed: se não for possível consultar metadados/antivírus, recusa parar ou desativar
    const mgrBroken = new ServiceManager(
      undefined,
      async () => {
        throw new Error('WMI_UNAVAILABLE');
      },
      async (_bin, args) => {
        scCalls.push([...args]);
        return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
      }
    );
    await expect(mgrBroken.control('CustomSvc', 'stop')).rejects.toThrow(/SERVICE_PROTECTION_UNVERIFIED|não foi possível confirmar/i);
    await expect(mgrBroken.control('CustomSvc', 'set-disabled')).rejects.toThrow(/SERVICE_PROTECTION_UNVERIFIED|não foi possível confirmar/i);
    expect(scCalls).toHaveLength(0);
  });

  it('modo original de inicialização é preservado após duas mudanças seguidas e limpo após restaurar', async () => {
    const dir = makeTempDir('coreshift-v301-e5-mode-');
    const db = new CoreDatabase(join(dir, 'svc-mode.sqlite'));
    let currentQc: string = WINDOWS_CLI_OUTPUTS.sc.qcAutoDelayed.ptBR;
    const scCalls: string[][] = [];

    const mgr = new ServiceManager(
      undefined,
      async () => ({
        services: [
          {
            name: 'Spooler',
            displayName: 'Spooler',
            state: 'Running',
            startMode: 'AutoDelayed',
            pathName: 'C:\\Windows\\System32\\spoolsv.exe',
            description: null,
            dependencies: []
          }
        ],
        servicesStatus: 'ok' as const, antivirusStatus: 'ok' as const, antivirusProducts: []
      }),
      async (_bin, args) => {
        scCalls.push([...args]);
        if (args[0] === 'qc') {
          return { exitCode: 0, stdout: currentQc, stderr: '', durationMs: 1 };
        }
        if (args[0] === 'config' && args.includes('demand')) {
          currentQc = WINDOWS_CLI_OUTPUTS.sc.qcDemand.ptBR;
        }
        if (args[0] === 'config' && args.includes('delayed-auto')) {
          currentQc = WINDOWS_CLI_OUTPUTS.sc.qcAutoDelayed.ptBR;
        }
        return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
      },
      db
    );

    // 1ª mudança: AutoDelayed -> Manual (deve salvar AutoDelayed)
    await mgr.control('Spooler', 'set-manual');
    // 2ª mudança: Manual -> Disabled (NÃO pode sobrescrever o AutoDelayed original!)
    await mgr.control('Spooler', 'set-disabled');

    const listedBeforeUndo = await mgr.list();
    expect(listedBeforeUndo[0]?.previousStartMode).toBe('AutoDelayed');

    // Restaurar modo original -> aplica delayed-auto e limpa o registro salvo
    scCalls.length = 0;
    const restored = await mgr.restorePreviousStartMode('Spooler');
    expect(restored.restoredMode).toBe('AutoDelayed');
    expect(scCalls.some((c) => c[0] === 'config' && c.includes('delayed-auto'))).toBe(true);

    const listedAfterUndo = await mgr.list();
    expect(listedAfterUndo[0]?.previousStartMode).toBeNull();

    db.close();
  });
});
