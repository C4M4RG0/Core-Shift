import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GamingService } from '@core/gaming/gaming-service';
import type { RegistryReader } from '@core/optimization-engine/registry-reader';
import type { RegistryWriter } from '@core/optimization-engine/registry-writer';
import type { ExecResult } from '@core/security/exec';
import { parseScStartMode, ServiceManager } from '@core/services/service-manager';
import { CoreDatabase } from '@core/storage/database';
import { translateAppError } from '@shared/lib/error-translator';

const res = (exitCode: number, stdout = ''): ExecResult => ({ exitCode, stdout, stderr: '' }) as ExecResult;

const SERVICE_KEY = 'service.prev_start_mode:spooler';
const PLAN_KEY = 'gaming.previous_power_plan_guid';
const BALANCED = '381b4222-f694-41f0-9685-ff5bb260df2e';
const HIGH = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
const SAVER = 'a1841308-3541-4fab-bc81-f71556f20b4a';

/** Banco com linha ilegível: `getKvState` devolve null, igual a "não existe". */
function corruptRow(db: CoreDatabase, key: string): void {
  const raw = (db as unknown as { db: { prepare(sql: string): { run(...a: unknown[]): void } } }).db;
  raw
    .prepare('INSERT OR REPLACE INTO app_kv_state (key, value_json, updated_at) VALUES (?, ?, ?)')
    .run(key, '{ilegível', 1);
}

function rawRow(db: CoreDatabase, key: string): string | undefined {
  const raw = (db as unknown as { db: { prepare(sql: string): { get(k: string): unknown } } }).db;
  return (raw.prepare('SELECT value_json FROM app_kv_state WHERE key = ?').get(key) as { value_json: string } | undefined)
    ?.value_json;
}

let db: CoreDatabase;
beforeEach(() => {
  db = new CoreDatabase(':memory:');
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

/** Falhas de armazenamento comuns a Serviços e plano de energia. */
const STORAGE_FAILURES: Array<[string, (key: string) => void]> = [
  ['banco indisponível', () => db.close()],
  ['erro ao ler o original já salvo', (key) => corruptRow(db, key)],
  [
    'erro ao gravar o original',
    () => {
      vi.spyOn(db, 'setKvState').mockImplementation(() => {
        throw new Error('disk full');
      });
    }
  ],
  ['gravação que não foi confirmada', () => void vi.spyOn(db, 'setKvState').mockImplementation(() => {})]
];

describe('v3.0.3 Etapa 1 — Serviços: o modo original é salvo antes da mudança', () => {
  const START_TYPE: Record<string, string> = {
    auto: '2   AUTO_START',
    'delayed-auto': '2   AUTO_START  (DELAYED)',
    demand: '3   DEMAND_START',
    disabled: '4   DISABLED'
  };

  function makeServices(over: { qc?: () => ExecResult; config?: (mode: string) => ExecResult; state?: () => string } = {}) {
    const win = { mode: 'delayed-auto' };
    const calls: string[][] = [];
    const mgr = new ServiceManager(
      undefined,
      async () => ({
        services: [
          {
            name: 'Spooler', displayName: 'Spooler', state: 'Running', startMode: 'AutoDelayed',
            pathName: 'C:\\Windows\\System32\\spoolsv.exe', description: null, dependencies: []
          }
        ],
        servicesStatus: 'ok', antivirusStatus: 'ok', antivirusProducts: []
      }),
      async (_bin, args) => {
        calls.push([...args]);
        if (args[0] === 'qc') return over.qc?.() ?? res(0, `        TIPO_DE_INÍCIO     : ${START_TYPE[win.mode]}\r\n`);
        if (args[0] === 'query') return res(0, `        ESTADO             : ${over.state?.() ?? '1  STOPPED'}\r\n`);
        if (args[0] === 'config') {
          const forced = over.config?.(args[3]!);
          if (forced) return forced;
          win.mode = args[3]!;
        }
        return res(0);
      },
      db,
      async () => {},
      { pollIntervalMs: 1, stateTimeoutMs: 10 }
    );
    return { mgr, win, configs: () => calls.filter((c) => c[0] === 'config') };
  }

  it.each<[string, () => ExecResult]>([
    ['sc qc falha', () => res(5)],
    ['sc qc lança erro', () => { throw new Error('spawn'); }],
    ['modo não reconhecido', () => res(0, '        TIPO_DE_INÍCIO     : 1   SYSTEM_START\r\n')],
    ['"DISABLED" só no caminho do executável', () => res(0, '   TIPO : 1   SYSTEM_START\r\n   CAMINHO : C:\\DISABLED\\a.exe\r\n')]
  ])('%s: recusa sem chamar sc config', async (_label, qc) => {
    const t = makeServices({ qc });
    const err = await t.mgr.control('Spooler', 'set-disabled').catch((e: Error) => e);
    expect(translateAppError(err).code).toBe('ORIGINAL_NOT_SAVED');
    expect(translateAppError(err).message).toMatch(/modo de inicialização.*Nada foi alterado/s);
    expect(t.configs()).toEqual([]);
    expect(db.getKvState(SERVICE_KEY)).toBeNull();
  });

  it.each(STORAGE_FAILURES)('%s: recusa sem chamar sc config', async (_label, breakStorage) => {
    const t = makeServices();
    breakStorage(SERVICE_KEY);
    const err = await t.mgr.control('Spooler', 'set-disabled').catch((e: Error) => e);
    expect(translateAppError(err).code).toBe('ORIGINAL_NOT_SAVED');
    expect(t.configs()).toEqual([]);
  });

  it('erro ao ler não sobrescreve o original já guardado', async () => {
    const t = makeServices();
    corruptRow(db, SERVICE_KEY);
    await t.mgr.control('Spooler', 'set-disabled').catch(() => {});
    expect(rawRow(db, SERVICE_KEY)).toBe('{ilegível');
  });

  it('o original já está salvo no momento do sc config', async () => {
    let savedAtConfig: unknown;
    const t = makeServices({ config: () => { savedAtConfig = db.getKvState(SERVICE_KEY); return res(0); } });
    await t.mgr.control('Spooler', 'set-disabled');
    expect(savedAtConfig).toMatchObject({ scArg: 'delayed-auto' });
  });

  it('sc config falha: descarta o original recém-criado, mas mantém um que já existia', async () => {
    let fail = true;
    const t = makeServices({ config: () => (fail ? res(5) : (undefined as unknown as ExecResult)) });
    await expect(t.mgr.control('Spooler', 'set-manual')).rejects.toThrow();
    expect(db.getKvState(SERVICE_KEY)).toBeNull();

    fail = false;
    await t.mgr.control('Spooler', 'set-manual');
    fail = true;
    await expect(t.mgr.control('Spooler', 'set-disabled')).rejects.toThrow();
    expect(db.getKvState(SERVICE_KEY)).toMatchObject({ scArg: 'delayed-auto' });
  });

  it('sc config sem resposta, mas com a mudança feita: mantém o original', async () => {
    const t = makeServices({ config: (mode) => { t.win.mode = mode; throw new Error('TIMEOUT'); } });
    await expect(t.mgr.control('Spooler', 'set-disabled')).rejects.toThrow('TIMEOUT');
    expect(db.getKvState(SERVICE_KEY)).toMatchObject({ scArg: 'delayed-auto' });
  });

  it('restaurar só apaga o original quando a nova consulta confirma o modo', async () => {
    let ignore = false;
    const t = makeServices({ config: () => (ignore ? res(0) : (undefined as unknown as ExecResult)) });
    await t.mgr.control('Spooler', 'set-disabled');

    ignore = true;
    await expect(t.mgr.restorePreviousStartMode('Spooler')).rejects.toThrow(/não foi confirmada/);
    expect(db.getKvState(SERVICE_KEY)).toMatchObject({ scArg: 'delayed-auto' });

    ignore = false;
    await expect(t.mgr.restorePreviousStartMode('Spooler')).resolves.toMatchObject({ restoredMode: 'AutoDelayed' });
    expect(t.win.mode).toBe('delayed-auto');
    expect(db.getKvState(SERVICE_KEY)).toBeNull();
  });

  it('parar confirma STOPPED e avisa quando o prazo acaba', async () => {
    await expect(makeServices().mgr.control('Spooler', 'stop')).resolves.toMatchObject({ ok: true });
    await expect(makeServices({ state: () => '3  STOP_PENDING' }).mgr.control('Spooler', 'stop')).rejects.toThrow(
      /parada.*não foi confirmada.*STOP_PENDING/
    );
  });

  it('iniciar, parar e reiniciar continuam funcionando sem o banco', async () => {
    db.close();
    let started = false;
    const t = makeServices({ state: () => (started ? '4  RUNNING' : ((started = true), '1  STOPPED')) });
    await expect(t.mgr.control('Spooler', 'restart')).resolves.toMatchObject({ ok: true });
    await expect(t.mgr.control('Spooler', 'start')).resolves.toMatchObject({ ok: true });
    await expect(makeServices().mgr.control('Spooler', 'stop')).resolves.toMatchObject({ ok: true });
  });

  it('parseScStartMode lê apenas o campo do modo', () => {
    expect(parseScStartMode('  START_TYPE : 3   DEMAND_START\r\n  PATH : C:\\AUTO_START\\a.exe')?.scArg).toBe('demand');
  });
});

describe('v3.0.3 Etapa 1 — plano de energia: o plano anterior é salvo antes da troca', () => {
  function makeGaming(over: { active?: () => ExecResult; set?: (guid: string) => ExecResult | undefined } = {}) {
    const win = { plan: BALANCED };
    const calls: string[][] = [];
    const svc = new GamingService(
      db,
      { read: async () => ({ exists: false, value: null, type: null }) } as unknown as RegistryReader,
      {} as RegistryWriter,
      undefined,
      // A varredura de jogos falha sempre: trocar o plano não pode depender dela
      async () => { throw new Error('games-detect falhou'); },
      async (_bin, args) => {
        calls.push([...args]);
        if (args[0] === '/getactivescheme') {
          return over.active?.() ?? res(0, `GUID do Esquema de Energia: ${win.plan}  (Equilibrado)\r\n`);
        }
        const forced = over.set?.(args[1]!);
        if (forced) return forced;
        win.plan = args[1]!;
        return res(0);
      }
    );
    return { svc, win, sets: () => calls.filter((c) => c[0] === '/setactive') };
  }

  it('salva o plano ativo mesmo com a detecção de jogos falhando, em qualquer idioma', async () => {
    let savedAtSet: unknown;
    const t = makeGaming({
      active: () => res(0, `電源設定の GUID: ${BALANCED.toUpperCase()}  (バランス)\r\n`),
      set: () => { savedAtSet = db.getKvState(PLAN_KEY); return undefined; }
    });
    await expect(t.svc.setPowerPlan(HIGH)).resolves.toMatchObject({ previousGuid: BALANCED });
    expect(savedAtSet).toBe(BALANCED);
  });

  it.each<[string, () => ExecResult]>([
    ['consulta falha', () => res(1)],
    ['consulta lança erro', () => { throw new Error('spawn'); }],
    ['resposta sem GUID', () => res(0, 'texto desconhecido')]
  ])('%s: recusa sem chamar powercfg /setactive', async (_label, active) => {
    const t = makeGaming({ active });
    const err = await t.svc.setPowerPlan(HIGH).catch((e: Error) => e);
    expect(translateAppError(err).code).toBe('ORIGINAL_NOT_SAVED');
    expect(translateAppError(err).message).toMatch(/plano de energia.*Nada foi alterado/s);
    expect(t.sets()).toEqual([]);
  });

  it.each(STORAGE_FAILURES)('%s: recusa sem chamar powercfg /setactive', async (_label, breakStorage) => {
    const t = makeGaming();
    breakStorage(PLAN_KEY);
    const err = await t.svc.setPowerPlan(HIGH).catch((e: Error) => e);
    expect(translateAppError(err).code).toBe('ORIGINAL_NOT_SAVED');
    expect(t.sets()).toEqual([]);
    expect((await t.svc.getStatus()).previousPowerPlanGuid).toBeNull();
  });

  it('duas trocas preservam o primeiro plano', async () => {
    const t = makeGaming();
    await t.svc.setPowerPlan(HIGH);
    await expect(t.svc.setPowerPlan(SAVER)).resolves.toMatchObject({ previousGuid: BALANCED });
  });

  it('escolher o plano já ativo não cria um anterior', async () => {
    const t = makeGaming();
    await expect(t.svc.setPowerPlan(BALANCED.toUpperCase())).resolves.toMatchObject({ ok: true, previousGuid: null });
    expect(db.getKvState(PLAN_KEY)).toBeNull();
  });

  it('powercfg falha: descarta o anterior recém-criado, mas mantém um que já existia', async () => {
    let fail = true;
    const t = makeGaming({ set: () => (fail ? res(1) : undefined) });
    await expect(t.svc.setPowerPlan(HIGH)).rejects.toThrow();
    expect(db.getKvState(PLAN_KEY)).toBeNull();
    fail = false;
    await t.svc.setPowerPlan(HIGH);
    fail = true;
    await expect(t.svc.setPowerPlan(SAVER)).rejects.toThrow();
    expect(db.getKvState(PLAN_KEY)).toBe(BALANCED);
  });

  it('restaurar só apaga o anterior quando a nova consulta confirma o plano', async () => {
    let ignore = false;
    const t = makeGaming({ set: () => (ignore ? res(0) : undefined) });
    await t.svc.setPowerPlan(HIGH);
    ignore = true;
    await expect(t.svc.restorePreviousPowerPlan()).rejects.toThrow(/não foi confirmada/);
    expect(db.getKvState(PLAN_KEY)).toBe(BALANCED);
    ignore = false;
    await expect(t.svc.restorePreviousPowerPlan()).resolves.toMatchObject({ restoredGuid: BALANCED });
    expect(t.win.plan).toBe(BALANCED);
    expect(db.getKvState(PLAN_KEY)).toBeNull();
  });

  it('a tela só promete a restauração quando há plano anterior salvo e mostra o motivo da recusa', async () => {
    const { powerPlanChangedMessage } = await import('@renderer/lib/gaming-messages');
    expect(powerPlanChangedMessage(BALANCED)).toMatch(/restaurar o plano anterior/);
    expect(powerPlanChangedMessage(null)).not.toMatch(/restaurar/);
    const page = readFileSync('src/renderer/pages/GamingPage.tsx', 'utf8');
    expect(page).toContain('powerPlanChangedMessage(res.previousGuid)');
    expect(page).toContain("translateAppError(err, 'Plano de energia')");
  });
});
