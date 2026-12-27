import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateProcessProtection, ProcessManager } from '@core/processes/process-manager';
import { evaluateServiceProtection, ServiceManager } from '@core/services/service-manager';
import { evaluateStartupProtection, StartupManager } from '@core/windows-mgmt/startup-manager';
import { AppsManager, evaluateAppProtection } from '@core/windows-mgmt/apps-manager';
import { CleanupManager } from '@core/windows-mgmt/cleanup-manager';

describe('v0.3.0 — Gerenciamento Seguro do Windows', () => {
  it('protege processos críticos do Windows e bloqueia encerramento', async () => {
    expect(evaluateProcessProtection('lsass', 680).protected).toBe(true);
    expect(evaluateProcessProtection('MsMpEng', 3200).protected).toBe(true);
    expect(evaluateProcessProtection('System', 4).protected).toBe(true);
    expect(evaluateProcessProtection('notepad', 9999).protected).toBe(false);

    const pm = new ProcessManager();
    await expect(pm.terminate(680, 'lsass')).rejects.toThrow(/PROCESS_PROTECTED/);
  });

  it('protege serviços essenciais de segurança/atualização/rede e bloqueia parada/desativação', async () => {
    expect(evaluateServiceProtection('WinDefend').protected).toBe(true);
    expect(evaluateServiceProtection('mpssvc').protected).toBe(true);
    expect(evaluateServiceProtection('wuauserv').protected).toBe(true);
    expect(evaluateServiceProtection('PrintWorkflowUserSvc').protected).toBe(false);

    const sm = new ServiceManager();
    await expect(sm.control('WinDefend', 'stop')).rejects.toThrow(/SERVICE_PROTECTED/);
    await expect(sm.control('wuauserv', 'set-disabled')).rejects.toThrow(/SERVICE_PROTECTED/);
  });

  it('protege itens de inicialização essenciais e bloqueia HKLM sem elevação', async () => {
    expect(evaluateStartupProtection('SecurityHealth').protected).toBe(true);
    expect(evaluateStartupProtection('Spotify').protected).toBe(false);

    const st = new StartupManager();
    await expect(st.setEnabled('SecurityHealth', 'hkcu-run', false)).rejects.toThrow(/STARTUP_PROTECTED/);
    await expect(st.setEnabled('SomeApp', 'hklm-run', false)).rejects.toThrow(/HKCU/i);
  });

  it('protege Microsoft Store, Defender e runtimes no Debloat e gera guia de reinstalação', async () => {
    expect(evaluateAppProtection('Microsoft.WindowsStore', 'store-appx').protected).toBe(true);
    expect(evaluateAppProtection('Microsoft.SecHealthUI', 'store-appx').protected).toBe(true);
    expect(evaluateAppProtection('Microsoft.VCLibs.140.00', 'store-appx').protected).toBe(true);
    expect(evaluateAppProtection('Microsoft.BingNews', 'store-appx').protected).toBe(false);

    const am = new AppsManager(undefined, async () => ({
      apps: [
        {
          name: 'Microsoft.WindowsStore',
          displayName: 'Microsoft Store',
          publisher: 'Microsoft',
          version: '22400.1',
          category: 'store-appx',
          packageFullName: 'Microsoft.WindowsStore_22400.1_x64__8wekyb3d8bbwe'
        },
        {
          name: 'Microsoft.BingNews',
          displayName: 'Microsoft News',
          publisher: 'Microsoft',
          version: '4.55',
          category: 'store-appx',
          packageFullName: 'Microsoft.BingNews_4.55_x64__8wekyb3d8bbwe'
        }
      ]
    }));

    const list = await am.list();
    expect(list.find((a) => a.name === 'Microsoft.WindowsStore')?.removable).toBe(false);
    expect(list.find((a) => a.name === 'Microsoft.BingNews')?.removable).toBe(true);
    const bingNewsGuide = list.find((a) => a.name === 'Microsoft.BingNews')?.reinstallGuide;
    expect(bingNewsGuide).toContain('Appx/MSIX');
    expect(bingNewsGuide).not.toContain('winget install');

    await expect(
      am.removeAppx('Microsoft.WindowsStore', 'Microsoft.WindowsStore_22400.1_x64__8wekyb3d8bbwe')
    ).rejects.toThrow(/APP_PROTECTED/);
  });

  it('analisa e limpa apenas arquivos dentro dos diretórios temporários permitidos', async () => {
    const base = mkdtempSync(join(tmpdir(), 'coreshift-cleanup-'));
    try {
      const f1 = join(base, 'temp1.tmp');
      const f2 = join(base, 'temp2.log');
      writeFileSync(f1, 'conteudo temporario 1', 'utf8');
      writeFileSync(f2, 'conteudo temporario 2222', 'utf8');

      // Disco simulado: a consulta real abre o PowerShell várias vezes e é coberta em temp-volume-protection-etapa1-v213
      const cm = new CleanupManager(undefined, { 'user-temp': base }, undefined, async () => ({
        driveType: 3,
        busType: 'NVMe',
        osSystemDrive: process.env.SystemDrive ?? 'C:'
      }));
      const scan = await cm.scan();
      const tempCat = scan.categories.find((c) => c.id === 'user-temp')!;
      expect(tempCat.accessible).toBe(true);
      expect(tempCat.fileCount).toBe(2);
      expect(tempCat.reclaimableBytes).toBeGreaterThan(30);

      // Chamada somente com categorias apenas prepara a prévia e não exclui arquivos
      const pending = await cm.execute(['user-temp']);
      expect(pending.confirmationRequired).toBe(true);
      expect(pending.deletedFiles).toBe(0);
      expect(existsSync(f1)).toBe(true);
      expect(existsSync(f2)).toBe(true);

      // Execução vinculada ao plano imutável confirmado remove os arquivos elegíveis
      const exec = await cm.executePlan(pending.planId, true);
      expect(exec.deletedFiles).toBe(2);
      expect(existsSync(f1)).toBe(false);
      expect(existsSync(f2)).toBe(false);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
