import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const runBinaryMock = vi.hoisted(() => vi.fn());

vi.mock('@core/security/exec', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@core/security/exec')>();
  return {
    ...actual,
    runBinary: runBinaryMock
  };
});

import { GamingService, parseGpuPrefString } from '@core/gaming/gaming-service';
import type { RegistryReader } from '@core/optimization-engine/registry-reader';
import type { RegistryWriter } from '@core/optimization-engine/registry-writer';
import { ExecError } from '@core/security/exec';
import { CoreDatabase } from '@core/storage/database';
import {
  gamingDeleteProfileArgsSchema,
  gamingSaveProfileArgsSchema,
  gamingSetPowerPlanArgsSchema
} from '@shared/schemas/ipc';

const cleanupPaths: string[] = [];

function makeTempDb(): CoreDatabase {
  const dir = mkdtempSync(join(tmpdir(), 'coreshift-gaming-e4-'));
  cleanupPaths.push(dir);
  return new CoreDatabase(join(dir, 'gaming.sqlite'));
}

function makeRegistryMocks(opts?: { writeOk?: boolean; writeError?: string }) {
  const writes: Array<{ hive: string; key: string; name: string; value: string | number }> = [];
  const deletes: Array<{ hive: string; key: string; name: string }> = [];
  const reader: RegistryReader = {
    async read(_hive, _key, valueName) {
      if (valueName === 'AutoGameModeEnabled') return { exists: true, type: 'REG_DWORD', value: 1 };
      if (valueName === 'GameDVR_Enabled') return { exists: true, type: 'REG_DWORD', value: 0 };
      if (valueName === 'HwSchMode') return { exists: true, type: 'REG_DWORD', value: 2 };
      if (valueName === 'C:\\Games\\Jogo\\jogo.exe') return { exists: true, type: 'REG_SZ', value: 'GpuPreference=1;' };
      return { exists: false, type: null, value: null };
    }
  };
  const writer: RegistryWriter = {
    async write(hive, key, name, _type, value) {
      writes.push({ hive, key, name, value });
      return opts?.writeOk === false
        ? { ok: false, error: opts.writeError ?? 'Acesso negado ao Registro.' }
        : { ok: true };
    },
    async deleteValue(hive, key, name) {
      deletes.push({ hive, key, name });
      return { ok: true };
    }
  };
  return { reader, writer, writes, deletes };
}

afterEach(() => {
  runBinaryMock.mockReset();
  while (cleanupPaths.length > 0) {
    const p = cleanupPaths.pop()!;
    try {
      rmSync(p, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('Etapa 4 — Gaming (parse PowerShell, erros/timeouts, planos de energia e validação IPC)', () => {
  it('interpreta saída JSON sanitizada do PowerShell games-detect incluindo inferência de executável via gpuPrefs', async () => {
    const db = makeTempDb();
    const { reader, writer } = makeRegistryMocks();
    const fixture = {
      games: [
        {
          id: 'steam-730',
          name: 'Counter-Strike 2',
          platform: 'steam',
          installDir: 'C:\\Games\\CS2',
          executablePath: null
        },
        {
          id: 'epic-fn',
          name: 'Alan Wake 2',
          platform: 'epic',
          installDir: 'D:\\Epic\\AW2',
          executablePath: 'D:\\Epic\\AW2\\AlanWake2.exe'
        }
      ],
      gpuPrefs: {
        'c:\\games\\cs2\\game\\bin\\win64\\cs2.exe': 'GpuPreference=2;',
        'd:\\epic\\aw2\\alanwake2.exe': 'GpuPreference=1;'
      },
      powerPlans: [
        { guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Equilibrado', active: true },
        { guid: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', name: 'Alto desempenho', active: false }
      ]
    };

    runBinaryMock.mockResolvedValueOnce({
      exitCode: 0,
      stdout: JSON.stringify(fixture),
      stderr: ''
    });

    try {
      const svc = new GamingService(db, reader, writer);
      const status = await svc.getStatus();
      expect(status.gameModeEnabled).toBe(true);
      expect(status.gameDvrEnabled).toBe(false);
      expect(status.hagsEnabled).toBe(true);
      expect(status.activePowerPlanGuid).toBe('381b4222-f694-41f0-9685-ff5bb260df2e');
      expect(status.games).toHaveLength(2);
      const cs2 = status.games.find((g) => g.id === 'steam-730')!;
      expect(cs2.executablePath).toBe('c:\\games\\cs2\\game\\bin\\win64\\cs2.exe');
      expect(cs2.gpuPreference).toBe('high-performance');
      const aw2 = status.games.find((g) => g.id === 'epic-fn')!;
      expect(aw2.gpuPreference).toBe('power-saving');
    } finally {
      db.close();
    }
  });

  it('degrada com segurança quando games-detect retorna JSON malformado, saída vazia ou timeout', async () => {
    const db = makeTempDb();
    const { reader, writer } = makeRegistryMocks();
    const svc = new GamingService(db, reader, writer);

    try {
      // 1. JSON malformado
      runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: '{games: [quebrado', stderr: '' });
      const badJson = await svc.getStatus();
      expect(badJson.games).toEqual([]);
      expect(badJson.powerPlans).toEqual([]);

      // 2. Saída vazia
      runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: '   ', stderr: '' });
      const emptyOut = await svc.getStatus();
      expect(emptyOut.games).toEqual([]);

      // 3. Timeout no PowerShell
      runBinaryMock.mockRejectedValueOnce(new ExecError('TIMEOUT', 'Tempo limite excedido'));
      const timedOut = await svc.getStatus();
      expect(timedOut.games).toEqual([]);
      expect(timedOut.activePowerPlanGuid).toBeNull();
    } finally {
      db.close();
    }
  });

  it('trata erros de plano de energia (powercfg != 0, restauração sem plano anterior) e erro de escrita no Registro', async () => {
    const db = makeTempDb();
    const { reader, writer, deletes } = makeRegistryMocks();
    const svc = new GamingService(db, reader, writer, undefined, async () => ({
      games: [],
      gpuPrefs: {},
      powerPlans: [
        { guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Equilibrado', active: true }
      ]
    }));

    try {
      await expect(svc.restorePreviousPowerPlan()).rejects.toThrow(/Nenhum plano de energia anterior/);

      // Falha do powercfg ao aplicar (consulta do plano ativo + /setactive)
      runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: 'GUID do Esquema de Energia: 381b4222-f694-41f0-9685-ff5bb260df2e  (Plano)', stderr: '' });
      runBinaryMock.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: 'Plano não encontrado.' });
      await expect(svc.setPowerPlan('8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c')).rejects.toThrow(/Plano não encontrado/);

      // Sucesso ao aplicar e depois restaurar
      runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: 'GUID do Esquema de Energia: 381b4222-f694-41f0-9685-ff5bb260df2e  (Plano)', stderr: '' });
      runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' });
      const applied = await svc.setPowerPlan('8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c');
      expect(applied.ok).toBe(true);
      expect(applied.previousGuid).toBe('381b4222-f694-41f0-9685-ff5bb260df2e');

      runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' });
      runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: 'GUID do Esquema de Energia: 381b4222-f694-41f0-9685-ff5bb260df2e  (Plano)', stderr: '' });
      const restored = await svc.restorePreviousPowerPlan();
      expect(restored.restoredGuid).toBe('381b4222-f694-41f0-9685-ff5bb260df2e');

      // Preferência 'default' remove entrada do Registro
      await svc.saveGameProfile({
        gameId: 'steam-1',
        gameName: 'Jogo Teste',
        platform: 'steam',
        executablePath: 'C:\\Games\\Jogo\\jogo.exe',
        gpuPreference: 'default',
        preferredPowerPlanGuid: null,
        notes: null
      });
      expect(deletes).toHaveLength(1);

      // Falha de escrita no Registro propaga erro claro ao usuário
      const failingMocks = makeRegistryMocks({ writeOk: false, writeError: 'Erro simulado HKCU' });
      const failingSvc = new GamingService(db, failingMocks.reader, failingMocks.writer);
      await expect(
        failingSvc.saveGameProfile({
          gameId: 'steam-2',
          gameName: 'Jogo 2',
          platform: 'steam',
          executablePath: 'C:\\Games\\Jogo2\\jogo2.exe',
          gpuPreference: 'high-performance',
          preferredPowerPlanGuid: null,
          notes: null
        })
      ).rejects.toThrow(/Erro simulado HKCU/);

      expect(parseGpuPrefString(undefined)).toBe('default');
      expect(parseGpuPrefString('GpuPreference=99;')).toBe('default');
    } finally {
      db.close();
    }
  });

  it('valida argumentos IPC de Gaming (GUID, confirmed, plataforma, preferência e campos extras)', () => {
    expect(
      gamingSetPowerPlanArgsSchema.safeParse({
        guid: '381b4222-f694-41f0-9685-ff5bb260df2e',
        confirmed: true
      }).success
    ).toBe(true);
    expect(
      gamingSetPowerPlanArgsSchema.safeParse({
        guid: 'not-a-guid',
        confirmed: true
      }).success
    ).toBe(false);
    expect(
      gamingSetPowerPlanArgsSchema.safeParse({
        guid: '381b4222-f694-41f0-9685-ff5bb260df2e',
        confirmed: false
      }).success
    ).toBe(false);

    expect(
      gamingSaveProfileArgsSchema.safeParse({
        gameId: 'steam-730',
        gameName: 'CS2',
        platform: 'steam',
        gpuPreference: 'high-performance'
      }).success
    ).toBe(true);
    expect(
      gamingSaveProfileArgsSchema.safeParse({
        gameId: 'a',
        gameName: 'CS2',
        platform: 'unknown-store',
        gpuPreference: 'turbo'
      }).success
    ).toBe(false);

    expect(gamingDeleteProfileArgsSchema.safeParse({ gameId: 'steam-730' }).success).toBe(true);
    expect(gamingDeleteProfileArgsSchema.safeParse({ gameId: 'x', extra: 1 }).success).toBe(false);
  });
});
