import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEEP_CLEAN_INITIAL_CATALOG } from '@core/deep-clean/catalog';
import { DeepCleanSessionController } from '@core/deep-clean/session-controller';
import {
  WindowsOfficialCleanupService,
  type OfficialCommandRunner
} from '@core/deep-clean/windows-official-actions';
import { isForbiddenRootPath } from '@core/deep-clean/path-expander';

const tmpDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Deep Clean — Rodada 4.1 (Resíduos do Windows e Ações Oficiais)', () => {
  it('detecta logs CBS arquivados (preservando CBS.log ativo), Minidumps >7d, Delivery Optimization e Windows Update >48h', async () => {
    const fakeWin = makeTempDir('coreshift-win41-');
    const cbsDir = path.join(fakeWin, 'Logs', 'CBS');
    const miniDir = path.join(fakeWin, 'Minidump');
    const wuDir = path.join(fakeWin, 'SoftwareDistribution', 'Download');
    fs.mkdirSync(cbsDir, { recursive: true });
    fs.mkdirSync(miniDir, { recursive: true });
    fs.mkdirSync(wuDir, { recursive: true });

    const oldTime = new Date(Date.now() - 10 * 24 * 3600 * 1000); // 10 dias atrás
    const recentTime = new Date(Date.now() - 2 * 3600 * 1000); // 2 horas atrás

    const cbsActive = path.join(cbsDir, 'CBS.log');
    const cbsOld = path.join(cbsDir, 'CbsPersist_20261101.cab');
    const miniOld = path.join(miniDir, '110126-12345-01.dmp');
    const miniRecent = path.join(miniDir, '120526-99999-01.dmp');
    const wuOld = path.join(wuDir, 'old-update.cab');
    const wuRecent = path.join(wuDir, 'active-download.cab');

    fs.writeFileSync(cbsActive, 'ativo', 'utf8');
    fs.writeFileSync(cbsOld, 'cab-antigo', 'utf8');
    fs.writeFileSync(miniOld, 'dmp-antigo', 'utf8');
    fs.writeFileSync(miniRecent, 'dmp-recente', 'utf8');
    fs.writeFileSync(wuOld, 'update-antigo', 'utf8');
    fs.writeFileSync(wuRecent, 'update-recente', 'utf8');

    fs.utimesSync(cbsActive, oldTime, oldTime);
    fs.utimesSync(cbsOld, oldTime, oldTime);
    fs.utimesSync(miniOld, oldTime, oldTime);
    fs.utimesSync(miniRecent, recentTime, recentTime);
    fs.utimesSync(wuOld, oldTime, oldTime);
    fs.utimesSync(wuRecent, recentTime, recentTime);

    const rules41 = DEEP_CLEAN_INITIAL_CATALOG.filter((r) => r.id.startsWith('core.win.'));
    const ctrl = new DeepCleanSessionController(undefined, rules41, () => ({ SystemRoot: fakeWin }));
    const session = await ctrl.runScanToCompletion({ mode: 'deep' });

    const page = ctrl.getPage({ sessionId: session.sessionId, limit: 50 });
    const names = page.items.map((i) => i.fileName).sort();

    // Deve incluir apenas os arquivos antigos elegíveis e preservar CBS.log, miniRecent e wuRecent
    expect(names).toEqual(['110126-12345-01.dmp', 'CbsPersist_20261101.cab', 'old-update.cab']);
    expect(isForbiddenRootPath('C:\\Windows\\WinSxS')).toBe(true);
    expect(isForbiddenRootPath('C:\\Windows\\Installer')).toBe(true);
  });

  it('detecta Windows.old com aviso explícito de perda de rollback e diferencia CompactOS de limpeza', async () => {
    const fakeDrive = makeTempDir('coreshift-drive-');
    fs.mkdirSync(path.join(fakeDrive, 'Windows.old'));

    const svc = new WindowsOfficialCleanupService(undefined, undefined, fakeDrive);
    const diag = await svc.getDiagnostics();

    expect(diag.windowsOldPresent).toBe(true);
    expect(diag.windowsOldRollbackWarning).toContain('rollback');
    expect(diag.compactOsNote).toContain('CompactOS');
    expect(diag.actions.map((a) => a.id)).toEqual(['dism-component-cleanup', 'recycle-bin-empty']);
  });

  it('executa DISM /StartComponentCleanup e Clear-RecycleBin apenas com confirmação irreversível', async () => {
    const runner = vi.fn<OfficialCommandRunner>(async (binary, args) => {
      if (binary === 'dism' && args.includes('/StartComponentCleanup')) {
        return { exitCode: 0, stdout: 'The operation completed successfully.', stderr: '' };
      }
      if (binary === 'powershell') {
        return { exitCode: 0, stdout: '', stderr: '' };
      }
      return { exitCode: 1, stdout: '', stderr: 'unexpected' };
    });

    const svc = new WindowsOfficialCleanupService(undefined, runner);

    await expect(svc.runAction('dism-component-cleanup', false)).rejects.toThrow(/irreversível/);
    expect(runner).not.toHaveBeenCalled();

    const dismRes = await svc.runAction('dism-component-cleanup', true);
    expect(dismRes.ok).toBe(true);
    expect(runner).toHaveBeenCalledWith('dism', ['/Online', '/Cleanup-Image', '/StartComponentCleanup'], 300000);

    const binRes = await svc.runAction('recycle-bin-empty', true);
    expect(binRes.ok).toBe(true);
  });
});
