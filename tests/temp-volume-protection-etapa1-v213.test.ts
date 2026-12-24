import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CleanupManager,
  createAppCleanupManager,
  createSystemDriveVolumeResolver,
  validateCleanupRootPath,
  type TempVolumeMeta,
  type TempVolumeResolver
} from '@core/windows-mgmt/cleanup-manager';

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

describe('v2.1.3 Etapa 1 — Proteção real de TEMP ligada ao app (fail-closed, realpath e tipo de disco)', () => {
  it('main.ts instancia CleanupManager com o resolvedor real de volume (nunca sem resolvedor)', async () => {
    const mainSrc = readFileSync(resolve(process.cwd(), 'src/main/main.ts'), 'utf8');
    expect(mainSrc).not.toMatch(/new\s+CleanupManager\(\s*logger\s*\)/);
    expect(mainSrc).toContain('createAppCleanupManager');

    const appCleanup = createAppCleanupManager();
    expect(appCleanup).toBeInstanceOf(CleanupManager);
    expect(appCleanup.hasVolumeResolver).toBe(true);
    expect(typeof createSystemDriveVolumeResolver).toBe('function');
    const cMeta = await createSystemDriveVolumeResolver()('C:');
    expect(cMeta).not.toBeNull();
    expect(cMeta?.driveType).toBe(3);
  });

  it('na dúvida, bloqueia (fail-closed): USB, removível, rede com letra, consulta nula/falha/timeout com 0 arquivos apagados', async () => {
    // Validação pura fail-closed
    expect(validateCleanupRootPath('E:\\Temp', null, 'C:')).toMatchObject({
      allowed: false,
      isSecondaryInternalDrive: false
    });
    expect(validateCleanupRootPath('E:\\Temp', null, 'C:').reason).toMatch(/Não foi possível confirmar o tipo do disco/i);

    expect(
      validateCleanupRootPath('E:\\Temp', { driveType: 3, busType: null, osSystemDrive: 'C:' }, 'C:').allowed
    ).toBe(false);

    // Exceção: unidade confirmada do Windows (C:) continua permitida quando só o barramento está indisponível
    expect(
      validateCleanupRootPath('C:\\Users\\Demo\\AppData\\Local\\Temp', {
        driveType: 3,
        busType: null,
        osSystemDrive: 'C:'
      }, 'C:')
    ).toMatchObject({
      allowed: true,
      drive: 'C:',
      isSecondaryInternalDrive: false
    });

    // Casos bloqueados no CleanupManager com arquivo real em pasta temporária
    const blockedResolvers: Array<{ label: string; resolver: TempVolumeResolver }> = [
      { label: 'USB', resolver: async () => ({ driveType: 3, busType: 'USB', osSystemDrive: 'C:' }) },
      { label: 'removível (DriveType=2)', resolver: async () => ({ driveType: 2, busType: 'USB', osSystemDrive: 'C:' }) },
      { label: 'unidade de rede com letra (DriveType=4)', resolver: async () => ({ driveType: 4, busType: null, osSystemDrive: 'C:' }) },
      { label: 'consulta retorna null', resolver: async () => null },
      {
        label: 'consulta lança erro / timeout',
        resolver: async () => {
          throw new Error('TIMEOUT');
        }
      }
    ];

    for (const { label, resolver } of blockedResolvers) {
      const dir = makeTempDir('coreshift-e1-block-');
      const file = join(dir, 'keep.tmp');
      writeFileSync(file, 'nao-apagar', 'utf8');

      const mgr = new CleanupManager(undefined, { 'user-temp': dir }, undefined, resolver);
      const scan = await mgr.scan();
      const userTemp = scan.categories.find((c) => c.id === 'user-temp')!;
      expect(userTemp.accessible, `esperava bloquear caso: ${label}`).toBe(false);
      expect(userTemp.fileCount).toBe(0);
      expect(userTemp.error).toBeTruthy();
      expect(existsSync(file)).toBe(true);
    }
  });

  it('permite disco interno secundário confirmado e marca isSecondaryInternalDrive=true', () => {
    const res = validateCleanupRootPath(
      'D:\\Temp',
      { driveType: 3, busType: 'SATA', osSystemDrive: 'C:' },
      'C:'
    );
    expect(res).toEqual({
      allowed: true,
      drive: 'D:',
      isSecondaryInternalDrive: true,
      reason: null
    });
  });

  it('bloqueia exclusão com 0 arquivos apagados quando o disco muda de tipo entre a prévia e a execução', async () => {
    const dir = makeTempDir('coreshift-e1-change-');
    const file = join(dir, 'item.tmp');
    writeFileSync(file, 'preservar', 'utf8');

    let currentMeta: TempVolumeMeta = { driveType: 3, busType: 'SATA', osSystemDrive: 'C:' };
    const mgr = new CleanupManager(
      undefined,
      { 'user-temp': dir },
      undefined,
      async () => currentMeta
    );

    const scan = await mgr.scan();
    const userTemp = scan.categories.find((c) => c.id === 'user-temp')!;
    expect(userTemp.accessible).toBe(true);
    expect(userTemp.fileCount).toBe(1);

    const plan = await mgr.preparePlan({ scanId: scan.scanId, categories: ['user-temp'] });

    // Disco passa a ser reportado como USB antes da execução
    currentMeta = { driveType: 2, busType: 'USB', osSystemDrive: 'C:' };
    await expect(mgr.executePlan(plan.planId, true)).rejects.toThrow(/TEMP_ROOT_BLOCKED/i);
    expect(existsSync(file)).toBe(true);
  });

  it('valida o caminho real (realpath) quando TEMP é uma junção/atalho apontando para destino bloqueado', async () => {
    const dir = makeTempDir('coreshift-e1-junc-');
    const file = join(dir, 'outside.tmp');
    writeFileSync(file, 'nao-apagar', 'utf8');

    // Simula que TEMP em C: resolve via realpath para uma unidade USB E:\ExternalTemp
    const mgr = new CleanupManager(
      undefined,
      { 'user-temp': dir },
      undefined,
      async (drive) =>
        drive === 'E:'
          ? { driveType: 2, busType: 'USB', osSystemDrive: 'C:' }
          : { driveType: 3, busType: 'NVMe', osSystemDrive: 'C:' },
      async () => 'E:\\ExternalTemp'
    );

    const scan = await mgr.scan();
    const userTemp = scan.categories.find((c) => c.id === 'user-temp')!;
    expect(userTemp.accessible).toBe(false);
    expect(userTemp.error).toMatch(/removível|externo|USB/i);
    expect(existsSync(file)).toBe(true);
  });

  it('pasta TEMP normal em C: continua funcionando sem regressão (prévia, plano e exclusão)', async () => {
    const dir = makeTempDir('coreshift-e1-normal-');
    const file = join(dir, 'ok.tmp');
    writeFileSync(file, '12345', 'utf8');

    const mgr = new CleanupManager(
      undefined,
      { 'user-temp': dir },
      undefined,
      async () => ({ driveType: 3, busType: 'NVMe', osSystemDrive: 'C:' })
    );

    const scan = await mgr.scan();
    const userTemp = scan.categories.find((c) => c.id === 'user-temp')!;
    expect(userTemp.accessible).toBe(true);
    expect(userTemp.fileCount).toBe(1);

    const plan = await mgr.preparePlan({ scanId: scan.scanId, categories: ['user-temp'] });
    const exec = await mgr.executePlan(plan.planId, true);
    expect(exec.deletedFiles).toBe(1);
    expect(existsSync(file)).toBe(false);
  });
});
