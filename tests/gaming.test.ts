import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GamingService, parseGpuPrefString } from '@core/gaming/gaming-service';
import type { RegistryReader } from '@core/optimization-engine/registry-reader';
import type { RegistryWriter } from '@core/optimization-engine/registry-writer';
import { CoreDatabase } from '@core/storage/database';
import { analyzeBottleneck } from '@shared/lib/bottleneck';
import type { MonitorSample } from '@shared/types/system';

function makeSample(cpuPct: number, gpuPct: number | null, ramPct: number): MonitorSample {
  const totalBytes = 16 * 1024 ** 3;
  const usedBytes = Math.round((ramPct / 100) * totalBytes);
  return {
    t: Date.now(),
    cpu: { usagePct: cpuPct, perCorePct: [cpuPct], freqMHz: 3800 },
    memory: {
      totalBytes,
      usedBytes,
      availableBytes: totalBytes - usedBytes,
      committedBytes: usedBytes,
      commitLimitBytes: totalBytes,
      cachedBytes: null
    },
    gpu: { usagePct: gpuPct, dedicatedUsedBytes: null },
    disk: { readBps: 0, writeBps: 0, activePct: 0 },
    net: { downBps: 0, upBps: 0 },
    processes: 100,
    threads: 1200,
    thermalZoneC: null,
    uptimeSec: 3600
  };
}

class MemoryRegistryMock implements RegistryReader, RegistryWriter {
  store = new Map<string, { type: 'REG_DWORD' | 'REG_SZ'; value: string | number }>();

  async read(hive: string, key: string, valueName: string) {
    const entry = this.store.get(`${hive}\\${key}::${valueName}`);
    if (!entry) return { exists: false, type: null, value: null };
    return { exists: true, type: entry.type, value: entry.value };
  }

  async write(hive: string, key: string, valueName: string, valueType: 'REG_DWORD' | 'REG_SZ', value: string | number) {
    this.store.set(`${hive}\\${key}::${valueName}`, { type: valueType, value });
    return { ok: true };
  }

  async deleteValue(hive: string, key: string, valueName: string) {
    this.store.delete(`${hive}\\${key}::${valueName}`);
    return { ok: true };
  }
}

describe('Modo Gaming — análise de gargalo, preferências de GPU e perfis por jogo', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function createTempDb(): CoreDatabase {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coreshift-gaming-test-'));
    tempDirs.push(dir);
    return new CoreDatabase(path.join(dir, 'test.sqlite'));
  }

  it('interpreta corretamente strings de preferência oficial de GPU (DirectX UserGpuPreferences)', () => {
    expect(parseGpuPrefString(undefined)).toBe('default');
    expect(parseGpuPrefString('GpuPreference=0;')).toBe('default');
    expect(parseGpuPrefString('GpuPreference=1;')).toBe('power-saving');
    expect(parseGpuPrefString('GpuPreference=2;')).toBe('high-performance');
  });

  it('classifica cenários de gargalo sem inventar ganhos de FPS', () => {
    expect(analyzeBottleneck([makeSample(30, 40, 50)]).status).toBe('insufficient-data');

    const memSamples = [makeSample(40, 45, 93), makeSample(42, 46, 94), makeSample(41, 44, 92)];
    expect(analyzeBottleneck(memSamples).status).toBe('memory-pressure');

    const cpuSamples = [makeSample(92, 55, 60), makeSample(88, 58, 60), makeSample(90, 52, 60)];
    expect(analyzeBottleneck(cpuSamples).status).toBe('cpu-bound');

    const gpuSamples = [makeSample(45, 96, 60), makeSample(50, 95, 60), makeSample(48, 97, 60)];
    expect(analyzeBottleneck(gpuSamples).status).toBe('gpu-bound');

    const balancedSamples = [makeSample(35, 50, 55), makeSample(38, 48, 56), makeSample(36, 52, 55)];
    expect(analyzeBottleneck(balancedSamples).status).toBe('balanced');
  });

  it('salva perfil por jogo no SQLite v5 e sincroniza HKCU UserGpuPreferences via mock', async () => {
    const db = createTempDb();
    const reg = new MemoryRegistryMock();
    reg.store.set('HKCU\\SOFTWARE\\Microsoft\\GameBar::AutoGameModeEnabled', { type: 'REG_DWORD', value: 1 });
    reg.store.set('HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers::HwSchMode', {
      type: 'REG_DWORD',
      value: 2
    });

    const exePath = 'C:\\Games\\CyberTest\\game.exe';
    const service = new GamingService(db, reg, reg, undefined, async () => ({
      games: [
        {
          id: 'steam:12345',
          name: 'Cyber Test',
          platform: 'steam',
          installDir: 'C:\\Games\\CyberTest',
          executablePath: exePath
        }
      ],
      gpuPrefs: {},
      powerPlans: [{ guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Equilibrado', active: true }]
    }));

    // Salva preferência de alto desempenho
    await service.saveGameProfile({
      gameId: 'steam:12345',
      gameName: 'Cyber Test',
      platform: 'steam',
      executablePath: exePath,
      gpuPreference: 'high-performance',
      preferredPowerPlanGuid: '381b4222-f694-41f0-9685-ff5bb260df2e',
      notes: 'Usar GPU dedicada'
    });

    expect(reg.store.get(`HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences::${exePath}`)).toEqual({
      type: 'REG_SZ',
      value: 'GpuPreference=2;'
    });

    const status = await service.getStatus();
    expect(status.gameModeEnabled).toBe(true);
    expect(status.hagsEnabled).toBe(true);
    expect(status.games).toHaveLength(1);
    expect(status.games[0]?.gpuPreference).toBe('high-performance');
    expect(status.games[0]?.profile?.notes).toBe('Usar GPU dedicada');

    // Reverter para 'default' remove a entrada de UserGpuPreferences
    await service.saveGameProfile({
      gameId: 'steam:12345',
      gameName: 'Cyber Test',
      platform: 'steam',
      executablePath: exePath,
      gpuPreference: 'default'
    });
    expect(reg.store.has(`HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences::${exePath}`)).toBe(false);

    // Remover perfil do banco
    const deletedRes = await service.deleteGameProfile('steam:12345');
    expect(deletedRes.deleted).toBe(true);
    expect(db.listGameProfiles()).toHaveLength(0);

    db.close();
  });

  it('rejeita GUID inválido ao tentar trocar plano de energia', async () => {
    const db = createTempDb();
    const reg = new MemoryRegistryMock();
    const service = new GamingService(db, reg, reg, undefined, async () => ({
      games: [],
      gpuPrefs: {},
      powerPlans: []
    }));

    await expect(service.setPowerPlan('not-a-valid-guid; rm -rf')).rejects.toThrow(/GUID.*inválido/i);
    await expect(service.restorePreviousPowerPlan()).rejects.toThrow(/Nenhum plano de energia anterior/i);
    db.close();
  });

  it('garante que games-detect.ps1 é estritamente somente leitura', () => {
    const scriptPath = path.resolve(process.cwd(), 'scripts/powershell/games-detect.ps1');
    const content = fs.readFileSync(scriptPath, 'utf8');
    expect(content).not.toMatch(/Set-ItemProperty|Remove-Item|New-ItemProperty|powercfg\s+\/setactive/i);
  });
});
