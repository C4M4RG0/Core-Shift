import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { QuarantineManager } from '@core/deep-clean/quarantine-manager';
import { DuplicatesRemovalService } from '@core/duplicates/duplicates-removal-service';
import { DuplicatesService } from '@core/duplicates/duplicates-service';
import { GamingService } from '@core/gaming/gaming-service';
import { WindowsRegistryReader } from '@core/optimization-engine/registry-reader';
import { WindowsRegistryWriter } from '@core/optimization-engine/registry-writer';
import { ProcessManager } from '@core/processes/process-manager';
import { evaluateServiceProtection, ServiceManager } from '@core/services/service-manager';
import { CoreDatabase } from '@core/storage/database';
import { createInventoryPresenceChecker } from '@core/windows-mgmt/debloat-restore-service';
import { StartupManager } from '@core/windows-mgmt/startup-manager';
import type { DuplicateScanConfig } from '@shared/types/duplicates';
import type { DebloatSnapshotItem } from '@shared/types/debloat-backup';
import type { RegistryData, RegistryHive, RegistryReadResult } from '@shared/types/optimization';
import type { SupportedRegistryWriteType } from '@core/optimization-engine/registry-writer';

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

describe('v3.0.0 Etapa 6 — Jogos, serviços, inicialização, duplicados e Debloat', () => {
  it('Jogos: aceita apóstrofo, & e acento no leitor/escritor, preserva opções do Windows, restaura GPU ao excluir e persiste plano de energia no banco', async () => {
    const dir = makeTempDir('coreshift-e6-gaming-');
    const dbPath = join(dir, 'gaming.sqlite');
    const db = new CoreDatabase(dbPath);

    // 1. Leitor e escritor aceitam caminho com apóstrofo, & e acento
    const regStore = new Map<string, string>();
    const exePath = "C:\\Jogos\\Baldur's Gate 3 & Ação\\bin\\bg3.exe";
    regStore.set(exePath, 'DirectXUserGlobalSettings=SwapEffectUpgradeEnable=1;AutoHDREnable=1;');

    const reader = new WindowsRegistryReader(async (_bin, args) => {
      const idx = args.indexOf('/v');
      const valName = idx >= 0 ? args[idx + 1]! : '';
      const existing = regStore.get(valName);
      if (existing === undefined) return { exitCode: 1, stdout: '', stderr: 'not found', durationMs: 1 };
      return {
        exitCode: 0,
        stdout: `HKEY_CURRENT_USER\\Software\\Microsoft\\DirectX\\UserGpuPreferences\r\n    ${valName}    REG_SZ    ${existing}\r\n`,
        stderr: '',
        durationMs: 1
      };
    });

    const readRes = await reader.read('HKCU', 'Software\\Microsoft\\DirectX\\UserGpuPreferences', exePath);
    expect(readRes.error).toBeUndefined();
    expect(readRes.exists).toBe(true);

    // Escritor real (sem invocar reg.exe no sistema: testamos via validação no GamingService + writer mockado + check direto)
    const writer = new WindowsRegistryWriter(async (_bin, args) => {
      if (args[0] === 'add') {
        const vIdx = args.indexOf('/v');
        const dIdx = args.indexOf('/d');
        regStore.set(args[vIdx + 1]!, args[dIdx + 1]!);
        return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
      }
      if (args[0] === 'query') {
        const vIdx = args.indexOf('/v');
        return regStore.has(args[vIdx + 1]!)
          ? { exitCode: 0, stdout: 'exists', stderr: '', durationMs: 1 }
          : { exitCode: 1, stdout: '', stderr: 'not found', durationMs: 1 };
      }
      if (args[0] === 'delete') {
        const vIdx = args.indexOf('/v');
        regStore.delete(args[vIdx + 1]!);
        return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
      }
      return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
    });

    const powerPlanCalls: string[][] = [];
    let activePlan = '381b4222-f694-41f0-9685-ff5bb260df2e';
    const powercfg = async (_bin: string, args: readonly string[]) => {
      powerPlanCalls.push([...args]);
      if (args[0] === '/setactive') activePlan = args[1]!;
      const stdout = args[0] === '/getactivescheme' ? `GUID do Esquema de Energia: ${activePlan}  (Plano)` : '';
      return { exitCode: 0, stdout, stderr: '', durationMs: 1 };
    };
    const gaming = new GamingService(
      db,
      reader,
      writer,
      undefined,
      async () => ({
        games: [],
        gpuPrefs: {},
        powerPlans: [
          { guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Equilibrado', active: true },
          { guid: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', name: 'Alto desempenho', active: false }
        ]
      }),
      powercfg
    );

    // Salva perfil preservando opções já existentes do Windows
    await gaming.saveGameProfile({
      gameId: 'bg3',
      gameName: "Baldur's Gate 3",
      platform: 'steam',
      executablePath: exePath,
      gpuPreference: 'high-performance'
    });

    const savedVal = regStore.get(exePath) ?? '';
    expect(savedVal).toContain('GpuPreference=2;');
    expect(savedVal).toContain('DirectXUserGlobalSettings=SwapEffectUpgradeEnable=1;');
    expect(savedVal).toContain('AutoHDREnable=1;');

    // Remover perfil restaura a preferência de GPU anterior
    await gaming.deleteGameProfile('bg3', true);
    expect(regStore.get(exePath)).toBe('DirectXUserGlobalSettings=SwapEffectUpgradeEnable=1;AutoHDREnable=1;');

    // Plano de energia anterior sobrevive à recriação do GamingService (persistido em SQLite)
    await gaming.setPowerPlan('8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c');
    const gamingAfterRestart = new GamingService(
      db,
      reader,
      writer,
      undefined,
      async () => ({
        games: [],
        gpuPrefs: {},
        powerPlans: [
          { guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Equilibrado', active: false },
          { guid: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', name: 'Alto desempenho', active: true }
        ]
      }),
      powercfg
    );
    const statusAfterRestart = await gamingAfterRestart.getStatus();
    expect(statusAfterRestart.previousPowerPlanGuid).toBe('381b4222-f694-41f0-9685-ff5bb260df2e');
    const restored = await gamingAfterRestart.restorePreviousPowerPlan();
    expect(restored.restoredGuid).toBe('381b4222-f694-41f0-9685-ff5bb260df2e');

    db.close();
  });

  it('Serviços: protege gpsvc/KeyIso/VaultSvc/BDESVC/EFS e antivírus registrado, aguarda STOPPED e RUNNING no restart e permite desfazer modo', async () => {
    for (const name of ['gpsvc', 'KeyIso', 'VaultSvc', 'BDESVC', 'EFS']) {
      expect(evaluateServiceProtection(name).protected).toBe(true);
    }

    const dir = makeTempDir('coreshift-e6-svc-');
    const db = new CoreDatabase(join(dir, 'svc.sqlite'));

    let stateSequence = ['STOP_PENDING', 'STOP_PENDING', 'STOPPED', 'START_PENDING', 'RUNNING'];
    let queryCalls = 0;
    const scCalls: string[][] = [];

    const svcManager = new ServiceManager(
      undefined,
      async () => ({
        services: [
          {
            name: 'KasperskyAVSvc',
            displayName: 'Kaspersky Endpoint Security',
            state: 'Running',
            startMode: 'Auto',
            pathName: '"C:\\Program Files\\Kaspersky Lab\\avp.exe"',
            description: 'Antivirus',
            dependencies: []
          },
          {
            name: 'Spooler',
            displayName: 'Spooler de Impressão',
            state: 'Running',
            startMode: 'Auto',
            pathName: 'C:\\Windows\\System32\\spoolsv.exe',
            description: 'Print Spooler',
            dependencies: []
          }
        ],
        servicesStatus: 'ok' as const, antivirusStatus: 'ok' as const, antivirusProducts: [
          { displayName: 'Kaspersky Endpoint Security', pathToSignedProductExe: 'C:\\Program Files\\Kaspersky Lab\\avp.exe' }
        ]
      }),
      async (_bin, args) => {
        scCalls.push([...args]);
        if (args[0] === 'query') {
          const st = stateSequence[Math.min(queryCalls, stateSequence.length - 1)]!;
          queryCalls += 1;
          const code = st === 'STOPPED' ? 1 : st === 'RUNNING' ? 4 : st === 'STOP_PENDING' ? 3 : 2;
          return { exitCode: 0, stdout: `        STATE              : ${code}  ${st}\r\n`, stderr: '', durationMs: 1 };
        }
        if (args[0] === 'qc') {
          return {
            exitCode: 0,
            stdout: '        START_TYPE         : 2   AUTO_START  (DELAYED)\r\n',
            stderr: '',
            durationMs: 1
          };
        }
        return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
      },
      db,
      async () => {},
      { pollIntervalMs: 1, stateTimeoutMs: 20 }
    );

    // Antivírus registrado deve aparecer protegido na listagem
    const listed = await svcManager.list();
    const av = listed.find((s) => s.name === 'KasperskyAVSvc');
    expect(av?.protected).toBe(true);

    // Restart lento: só envia start DEPOIS de ver STOPPED, e confirma RUNNING
    await svcManager.control('Spooler', 'restart');
    const startIdx = scCalls.findIndex((c) => c[0] === 'start');
    const queryCountBeforeStart = scCalls.slice(0, startIdx).filter((c) => c[0] === 'query').length;
    expect(queryCountBeforeStart).toBeGreaterThanOrEqual(3);

    // Restart que não volta para RUNNING deve falhar reportando estado real
    stateSequence = ['STOPPED', 'STOPPED', 'STOPPED', 'STOPPED', 'STOPPED'];
    queryCalls = 0;
    await expect(svcManager.control('Spooler', 'restart')).rejects.toThrow(/RUNNING|STOPPED|não iniciou/i);

    // Alterar modo salva anterior (AUTO_START DELAYED) e permite desfazer
    scCalls.length = 0;
    await svcManager.control('Spooler', 'set-manual');
    const undone = await svcManager.restorePreviousStartMode('Spooler');
    expect(undone.ok).toBe(true);
    expect(scCalls.some((c) => c[0] === 'config' && c.includes('delayed-auto'))).toBe(true);

    db.close();
  });

  it('Processos: recusa encerrar quando o PID foi reutilizado por outro executável/horário', async () => {
    const killedPids: number[] = [];
    const pm = new ProcessManager(
      undefined,
      async () => ({ processes: [] }),
      async (pid) => ({
        pid,
        name: 'other-important-app',
        executablePath: 'C:\\Apps\\other.exe',
        startTimeIso: '2026-12-24T15:00:00.000Z'
      }),
      async (_bin, args) => {
        killedPids.push(Number(args[1]));
        return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
      }
    );

    await expect(
      pm.terminate(4321, 'notepad', {
        executablePath: 'C:\\Windows\\System32\\notepad.exe',
        startTimeIso: '2026-12-24T14:00:00.000Z'
      })
    ).rejects.toThrow(/PID|reutilizado|alterado|diverg/i);
    expect(killedPids).toHaveLength(0);
  });

  it('Inicialização: aceita nomes com acento no StartupManager', async () => {
    const regCalls: string[][] = [];
    const sm = new StartupManager(
      undefined,
      async () => ({ items: [] }),
      async (_bin, args) => {
        regCalls.push([...args]);
        return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
      }
    );

    const res = await sm.setEnabled('Atualização de Áudio (Padrão)', 'hkcu-run', false);
    expect(res.ok).toBe(true);
    expect(regCalls).toHaveLength(1);
  });

  it('Duplicados: recalcula recuperável após mover 1 de 3, sincroniza quarentena, deduplica pastas sobrepostas e pula arquivos só-na-nuvem', async () => {
    const dir = makeTempDir('coreshift-e6-dup-');
    const rootA = join(dir, 'root');
    const subB = join(rootA, 'sub');
    mkdirSync(subB, { recursive: true });

    // 3 cópias idênticas de 100 bytes + 1 arquivo "nuvem" (OneDrive cloud-only)
    const content = 'A'.repeat(100);
    const f1 = join(rootA, 'foto.jpg');
    const f2 = join(subB, 'foto.jpg');
    const f3 = join(subB, 'foto_copia.jpg');
    const cloudFile = join(rootA, 'nuvem.jpg');
    writeFileSync(f1, content);
    writeFileSync(f2, content);
    writeFileSync(f3, content);
    writeFileSync(cloudFile, content);

    // Simula sistema de arquivos com ino === 0n + pastas sobrepostas (rootA e subB) + 1 arquivo cloud-only
    const dupSvc = new DuplicatesService(
      undefined,
      join(dir, 'quarantine'),
      async (p, opts) => {
        const { lstat } = await import('node:fs/promises');
        const st = await lstat(p, opts);
        return { ...st, ino: 0n, isFile: () => st.isFile(), isDirectory: () => st.isDirectory(), isSymbolicLink: () => st.isSymbolicLink() } as typeof st;
      },
      async (p) => p.endsWith('nuvem.jpg')
    );

    const config: DuplicateScanConfig = {
      roots: [rootA, subB],
      excludedDirs: [],
      criteria: {
        nameMode: 'off',
        ignoreExtension: false,
        typeMode: 'same-extension',
        useExtensionEquivalences: false,
        dateSource: 'modified',
        dateTolerance: 'ignore',
        sameSize: true,
        sameContent: true
      },
      filters: { includeHiddenOrSystem: false }
    };

    const started = dupSvc.startScan(config);
    // Aguarda conclusão
    let status = dupSvc.getStatus(started.sessionId);
    for (let i = 0; i < 100 && status?.phase !== 'completed'; i++) {
      await new Promise((r) => setTimeout(r, 20));
      status = dupSvc.getStatus(started.sessionId);
    }
    expect(status?.phase).toBe('completed');
    // Arquivo cloud-only foi pulado e contabilizado
    expect((status as { skippedCloudOnly?: number })?.skippedCloudOnly).toBe(1);

    const groups = dupSvc.getSessionGroups(started.sessionId)!;
    expect(groups).toHaveLength(1);
    // Pastas sobrepostas NÃO devem duplicar subB/foto.jpg (devem existir exatamente 3 arquivos)
    expect(groups[0]!.files).toHaveLength(3);
    expect(groups[0]!.reclaimableBytes).toBe(200);
    expect(status?.totalReclaimableBytes).toBe(200);

    // Move 1 de 3 cópias para quarentena
    const db = new CoreDatabase(join(dir, 'dup.sqlite'));
    const qm = new QuarantineManager(db, join(dir, 'quarantine'));
    const remSvc = new DuplicatesRemovalService(db, dupSvc, qm, async () => {});

    const targetFile = groups[0]!.files[2]!;
    const remRes = await remSvc.removeSelected({
      sessionId: started.sessionId,
      fileIds: [targetFile.id],
      mode: 'quarantine',
      confirmed: true
    });
    expect(remRes.movedCount).toBe(1);

    // Recalculou grupo, subgrupo e total recuperável: caiu de 200 para 100!
    const groupsAfter = dupSvc.getSessionGroups(started.sessionId)!;
    expect(groupsAfter[0]!.fileCount).toBe(2);
    expect(groupsAfter[0]!.reclaimableBytes).toBe(100);
    expect(dupSvc.getStatus(started.sessionId)?.totalReclaimableBytes).toBe(100);

    // Restaura pela tela do Deep Clean (direto no QuarantineManager) -> histórico de Duplicados reflete imediatamente!
    const batchBefore = remSvc.getBatch(remRes.batchId!)!;
    const qId = batchBefore.payload.items[0]!.quarantineId!;
    const qRestored = await qm.restoreItem(qId, false);
    expect(qRestored.restored).toBe(true);

    const batchAfter = remSvc.getBatch(remRes.batchId!)!;
    expect(batchAfter.restoredCount).toBe(1);

    db.close();
  });

  it('Debloat provisionado: presença apenas no usuário atual NÃO conta como pacote provisionado restaurado', async () => {
    const fakeApps = {
      getDebloatInventory: async () => ({
        provisionedAccessible: true,
        optionalFeaturesAccessible: true,
        capabilitiesAccessible: true,
        items: [
          {
            scope: 'appx-user',
            status: 'present',
            systemIdentifier: 'Microsoft.BingNews',
            packageFullName: 'Microsoft.BingNews_1.0.0_x64__8wekyb3d8bbwe'
          }
        ]
      })
    };

    const checker = createInventoryPresenceChecker(fakeApps as unknown as Parameters<typeof createInventoryPresenceChecker>[0]);
    const item = {
      id: 'item-1',
      scope: 'appx-provisioned',
      targetId: 'Microsoft.BingNews_1.0.0_x64__8wekyb3d8bbwe',
      systemIdentifier: 'Microsoft.BingNews'
    } as DebloatSnapshotItem;

    const result = await checker(item);
    expect(result.present).toBe(false);
  });
});
