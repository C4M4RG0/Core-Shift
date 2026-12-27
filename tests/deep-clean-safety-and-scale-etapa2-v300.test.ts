import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { QuarantineManager } from '@core/deep-clean/quarantine-manager';
import { DeepCleanSessionController } from '@core/deep-clean/session-controller';
import { parseWinapp2Subset } from '@core/deep-clean/winapp2-parser';
import { CoreDatabase } from '@core/storage/database';
import { validateWindowsVolumeTarget, type RawWindowsVolumeInfo } from '@core/tools/chkdsk-volume';
import { CleanupManager, validateCleanupRootPath } from '@core/windows-mgmt/cleanup-manager';
import { deepCleanPlanCreateArgsSchema } from '@shared/schemas/ipc';
import type { DeepCleanRule, DeepCleanVolumeInfo } from '@shared/types/deep-clean';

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

describe('v3.0.0 Etapa 2 — Limpeza segura em todos os caminhos, Winapp2, escala e quarentena completa', () => {
  it('allowlist de barramentos bloqueia USB, iSCSI (9), Virtual (14), Unknown (0) e falha de consulta no CleanupManager e no CHKDSK; permite SATA, NVMe, RAID e Storage Spaces', async () => {
    // Barramentos bloqueados (não pertencem à allowlist de disco interno)
    for (const bus of ['USB', '7', 'iSCSI', '9', 'Virtual', '14', 'File Backed Virtual', '15', '0', 'Unknown']) {
      expect(
        validateCleanupRootPath('E:\\Temp', { driveType: 3, busType: bus, osSystemDrive: 'C:' }, 'C:').allowed,
        `CleanupManager deveria bloquear busType=${bus}`
      ).toBe(false);

      const chkdskVol: RawWindowsVolumeInfo = {
        osSystemDrive: 'C:',
        volumeId: '\\\\?\\Volume{11111111-1111-1111-1111-111111111111}\\',
        fileSystem: 'NTFS',
        driveType: 3,
        busType: bus,
        isReadOnly: false,
        error: null
      };
      expect(
        validateWindowsVolumeTarget('C:', chkdskVol).valid,
        `CHKDSK deveria bloquear busType=${bus}`
      ).toBe(false);
    }

    // Barramentos internos confirmados (allowlist, incluindo RAID e Storage Spaces)
    for (const bus of ['SATA', 'NVMe', 'RAID', 'Storage Spaces', 'SAS', 'SCSI']) {
      expect(
        validateCleanupRootPath('D:\\Temp', { driveType: 3, busType: bus, osSystemDrive: 'C:' }, 'C:').allowed,
        `CleanupManager deveria permitir busType=${bus}`
      ).toBe(true);
    }

    // Erro de permissão (EACCES) ao resolver realpath DEVE bloquear (só ENOENT pode ser ignorado)
    const dir = makeTempDir('coreshift-e2-realpath-');
    const file = join(dir, 'keep.tmp');
    writeFileSync(file, 'nao-apagar', 'utf8');

    const mgr = new CleanupManager(
      undefined,
      { 'user-temp': dir },
      undefined,
      async () => ({ driveType: 3, busType: 'NVMe', osSystemDrive: 'C:' }),
      async () => {
        const err = new Error('permission denied') as NodeJS.ErrnoException;
        err.code = 'EACCES';
        throw err;
      }
    );
    const scan = await mgr.scan();
    const userTemp = scan.categories.find((c) => c.id === 'user-temp')!;
    expect(userTemp.accessible).toBe(false);
    expect(existsSync(file)).toBe(true);
  });

  it('Deep Clean bloqueia pasta TEMP em disco externo USB mesmo quando reportado como fixed (0 arquivos apagados)', async () => {
    const dir = makeTempDir('coreshift-e2-dc-usb-');
    const tempFile = join(dir, 'external.tmp');
    writeFileSync(tempFile, 'preservar-usb', 'utf8');
    const driveLetter = dir.slice(0, 2).toUpperCase();

    const rule: DeepCleanRule = {
      id: 'test.temp.usb',
      name: 'Temp USB Test',
      description: 'Teste',
      category: 'windows-temp',
      origin: 'coreshift-native',
      license: 'MIT',
      version: '1',
      validationState: 'verified',
      detectConditions: [],
      compatibility: { os: ['win10', 'win11'] },
      allowedRoots: ['%TEMP%'],
      includePatterns: ['**'],
      excludePatterns: [],
      minAgeHours: 0,
      requiresAdmin: false,
      risk: 'safe',
      sideEffects: 'Nenhum',
      recoveryMode: 'quarantine-supported',
      recoveryNote: '',
      maxDepth: 2
    };

    const usbVolume: DeepCleanVolumeInfo = {
      volumeId: 'vol-usb-ext-1',
      letter: driveLetter,
      label: 'SSD Externo USB',
      fileSystem: 'NTFS',
      totalBytes: 500_000_000_000,
      freeBytes: 200_000_000_000,
      driveType: 'fixed',
      busType: 'USB',
      isExternal: true,
      isSystemVolume: false,
      accessible: true,
      statusNote: null
    } as DeepCleanVolumeInfo;

    const ctrl = new DeepCleanSessionController(
      undefined,
      [rule],
      () => ({
        TEMP: dir,
        LOCALAPPDATA: dir,
        APPDATA: dir,
        USERPROFILE: dir,
        ProgramData: dir,
        SystemRoot: 'C:\\Windows'
      }),
      undefined,
      undefined,
      undefined,
      async () => [usbVolume]
    );

    const session = await ctrl.runScanToCompletion({ mode: 'quick', volumeIds: ['vol-usb-ext-1'] });
    expect(session.matchedCandidates).toBe(0);
    expect(existsSync(tempFile)).toBe(true);
  });

  it('Winapp2 mantém cada FileKey isolada (Logs|*.log não mistura com Cache|*.*|RECURSE) e aplica ExcludeKey PATH ou rejeita exclusão inválida', () => {
    const base = makeTempDir('coreshift-e2-winapp2-');
    const ini = [
      '[Demo App*]',
      'FileKey1=%LocalAppData%\\DemoApp\\Logs|*.log',
      'FileKey2=%LocalAppData%\\DemoApp\\Cache|*.*|RECURSE',
      'ExcludeKey1=PATH|%LocalAppData%\\DemoApp\\Cache\\Keep',
      '',
      '[Broken Exclude*]',
      'FileKey1=%LocalAppData%\\OtherApp\\Logs|*.log',
      'ExcludeKey1=INVALIDKIND|%LocalAppData%\\OtherApp\\Logs'
    ].join('\n');

    const parsed = parseWinapp2Subset(ini, 'test.ini', {
      LOCALAPPDATA: base,
      APPDATA: base,
      USERPROFILE: base,
      TEMP: base,
      ProgramData: base,
      SystemRoot: 'C:\\Windows'
    });

    // Broken Exclude deve ser rejeitada (nunca ignorada silenciosamente)
    expect(parsed.rejectedEntries.some((r) => r.section.includes('Broken Exclude'))).toBe(true);

    // Demo App deve gerar regras separadas por FileKey (Logs com *.log e depth 1; Cache com ** e depth 8)
    const demoRules = parsed.acceptedRules.filter((r) => r.name.includes('Demo App'));
    expect(demoRules.length).toBe(2);
    const logsRule = demoRules.find((r) => r.allowedRoots[0]?.includes('Logs'))!;
    const cacheRule = demoRules.find((r) => r.allowedRoots[0]?.includes('Cache'))!;
    expect(logsRule.includePatterns).toEqual(['*.log']);
    expect(logsRule.maxDepth).toBe(1);
    expect(cacheRule.includePatterns).toEqual(['**']);
    expect(cacheRule.maxDepth).toBe(8);
    expect(cacheRule.excludePatterns.some((p) => p.toLowerCase().includes('keep'))).toBe(true);
  });

  it('plano aceita 5.001 itens no schema IPC e execução limita eventos de progresso (throttle <= 4/s)', async () => {
    const ids5001 = Array.from({ length: 5001 }, (_, i) => `cand-${i + 1}`);
    expect(
      deepCleanPlanCreateArgsSchema.safeParse({
        sessionId: 'sess-5001',
        candidateIds: ids5001
      }).success
    ).toBe(true);

    // Teste de throttle de eventos com 300 arquivos (em vez de 601 eventos, deve emitir bem poucos!)
    const dir = makeTempDir('coreshift-e2-throttle-');
    const sub = join(dir, 'many');
    mkdirSync(sub, { recursive: true });
    for (let i = 0; i < 300; i += 1) {
      writeFileSync(join(sub, `f-${i}.tmp`), 'x', 'utf8');
    }

    const rule: DeepCleanRule = {
      id: 'test.many',
      name: 'Many',
      description: 'Many',
      category: 'windows-temp',
      origin: 'coreshift-native',
      license: 'MIT',
      version: '1',
      validationState: 'verified',
      detectConditions: [],
      compatibility: { os: ['win10', 'win11'] },
      allowedRoots: ['%TEMP%'],
      includePatterns: ['*.tmp'],
      excludePatterns: [],
      minAgeHours: 0,
      requiresAdmin: false,
      risk: 'safe',
      sideEffects: '',
      recoveryMode: 'quarantine-supported',
      recoveryNote: '',
      maxDepth: 2
    };

    const driveLetter = sub.slice(0, 2).toUpperCase();
    const ctrl = new DeepCleanSessionController(
      undefined,
      [rule],
      () => ({
        TEMP: sub,
        LOCALAPPDATA: dir,
        APPDATA: dir,
        USERPROFILE: dir,
        ProgramData: dir,
        SystemRoot: 'C:\\Windows'
      }),
      undefined,
      undefined,
      undefined,
      async () => [
        {
          volumeId: 'vol-local-1',
          letter: driveLetter,
          label: 'Local',
          fileSystem: 'NTFS',
          totalBytes: 500_000_000_000,
          freeBytes: 200_000_000_000,
          driveType: 'fixed',
          busType: 'NVMe',
          isExternal: false,
          isSystemVolume: true,
          accessible: true,
          statusNote: null
        } as DeepCleanVolumeInfo
      ]
    );

    const scan = await ctrl.runScanToCompletion({ mode: 'quick' });
    const eligible = ctrl.getEligibleSafeIds({ sessionId: scan.sessionId });
    expect(eligible.candidateIds.length).toBe(300);

    const plan = ctrl.createExecutionPlan(scan.sessionId, eligible.candidateIds);
    let eventCount = 0;
    const unsub = ctrl.subscribeExecProgress(() => {
      eventCount += 1;
    });
    const startedAt = performance.now();
    const report = await ctrl.executePlanToCompletion(plan.planId, {
      useQuarantine: false,
      confirmedIrreversible: true
    });
    const elapsedMs = performance.now() - startedAt;
    unsub();

    expect(report.counts.deleted).toBe(300);
    // O limite é por segundo, então depende da duração real: no máximo 4/s, mais os eventos
    // obrigatórios de início e fim. Sem throttle seriam >= 601 eventos.
    expect(eventCount).toBeLessThanOrEqual(Math.ceil(elapsedMs / 250) + 4);
    expect(eventCount).toBeLessThan(601);
  });

  it('quarentena com 60 itens suporta paginação (50 + 10), esvaziar quarentena e UI exige confirmação', async () => {
    const dir = makeTempDir('coreshift-e2-q60-');
    const qDir = join(dir, 'quarantine');
    const db = new CoreDatabase(join(dir, 'test.sqlite'));
    const qm = new QuarantineManager(db, qDir);

    for (let i = 0; i < 60; i += 1) {
      const f = join(dir, `item-${i}.tmp`);
      writeFileSync(f, `data-${i}`, 'utf8');
      await qm.quarantineFile({
        planId: 'plan-60',
        ruleId: 'rule-60',
        originalPath: f,
        fileName: `item-${i}.tmp`,
        sizeBytes: Buffer.byteLength(`data-${i}`)
      });
    }

    const ctrl = new DeepCleanSessionController(undefined, undefined, undefined, undefined, qm);
    const page1 = ctrl.listQuarantine(1, 50);
    const page2 = ctrl.listQuarantine(2, 50);

    expect(page1.activeCount).toBe(60);
    expect(page1.items).toHaveLength(50);
    expect(page1.totalPages).toBe(2);
    expect(page2.items).toHaveLength(10);

    const purgeAllRes = await (qm as unknown as { purgeAllItems: () => Promise<{ purgedCount: number; freedBytes: number }> }).purgeAllItems();
    expect(purgeAllRes.purgedCount).toBe(60);
    expect(purgeAllRes.freedBytes).toBeGreaterThan(0);
    expect(qm.listSummary().activeCount).toBe(0);

    const previewSrc = readFileSync(resolve(process.cwd(), 'src/renderer/components/DeepCleanPreviewTab.tsx'), 'utf8');
    const secSrc = readFileSync(resolve(process.cwd(), 'src/renderer/components/deep-clean/DeepCleanSecondaryPanels.tsx'), 'utf8');
    expect(secSrc).toContain('Esvaziar quarentena');
    expect(previewSrc).toContain('ConfirmDialog');
    db.close();
  });
});
