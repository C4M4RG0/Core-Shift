import { readFileSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { redactText } from '@core/diagnostics/support-bundle';
import { StorageAnalyzerService } from '@core/deep-clean/storage-analyzer';
import { CoreDatabase } from '@core/storage/database';
import { SystemMaintenanceService } from '@core/tools/maintenance-service';
import { translateAppError } from '@shared/lib/error-translator';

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

describe('v3.0.0 Etapa 7 — Privacidade unificada, textos e ciência de Resultado desconhecido', () => {
  it('Privacidade unificada: redactText oculta barras simples e duplas (JSON) de qualquer usuário e StorageAnalyzer oculta relativePath', async () => {
    const fakeUser = 'AliceFicticia';
    const otherUser = 'BobOutroUsuario';
    const fakePc = 'DESKTOP-SECRETO99';

    // 1. Support bundle redactText com JSON (barras duplas) e caminhos de outro usuário
    const jsonLike = JSON.stringify({
      host: fakePc,
      ownPath: `C:\\Users\\${fakeUser}\\Documents\\ProjetosPrivados\\contrato.pdf`,
      otherPath: `C:\\Users\\${otherUser}\\Desktop\\PlanilhaSecreta\\senhas.xlsx`,
      plainPath: `D:\\Users\\${otherUser}\\Downloads\\extrato.pdf`
    });

    const redacted = redactText(jsonLike, { username: fakeUser, computerName: fakePc });
    expect(redacted.text).not.toContain(fakeUser);
    expect(redacted.text).not.toContain(otherUser);
    expect(redacted.text).not.toContain(fakePc);
    expect(redacted.text).not.toContain('ProjetosPrivados');
    expect(redacted.text).not.toContain('PlanilhaSecreta');
    expect(redacted.text).not.toContain('contrato.pdf');
    expect(redacted.text).not.toContain('senhas.xlsx');

    // 2. StorageAnalyzer exportSanitizedJson não pode vazar usuário nem subpastas pessoais em relativePath
    const dir = makeTempDir('coreshift-e7-storage-');
    const userDir = join(dir, 'Users', fakeUser, 'DocumentosPrivados');
    mkdirSync(userDir, { recursive: true });
    writeFileSync(join(userDir, 'arquivo.txt'), 'conteudo-teste-12345');

    const analyzer = new StorageAnalyzerService();
    const started = analyzer.startAnalysis({ rootPath: dir });
    let rep = analyzer.getStatus(started.analysisId);
    for (let i = 0; i < 80 && rep?.status === 'running'; i++) {
      await new Promise((r) => setTimeout(r, 20));
      rep = analyzer.getStatus(started.analysisId);
    }
    expect(rep?.status).toBe('completed');

    const exported = analyzer.formatSanitizedExport(started.analysisId);
    expect(exported.json).not.toContain(fakeUser);
    expect(exported.json).not.toContain('DocumentosPrivados');
  });

  it('Tradutor único de erros: informa causa e próximo passo corretos sem sugerir Admin em timeout e sem expor caminhos pessoais', () => {
    const timeoutErr = translateAppError(new Error('TIMEOUT: comando excedeu o prazo em C:\\Users\\AliceFicticia\\file.txt'), 'Ferramentas');
    expect(timeoutErr.code).toBe('TIMEOUT');
    expect(timeoutErr.message).toMatch(/tempo limite/i);
    expect(timeoutErr.message).not.toMatch(/Administrador/i);
    expect(timeoutErr.message).not.toContain('AliceFicticia');

    const adminErr = translateAppError(new Error('ACCESS_DENIED: código 5'), 'Serviços');
    expect(adminErr.code).toBe('ACCESS_DENIED');
    expect(adminErr.message).toMatch(/Administrador/i);
  });

  it('Textos: bandeja não exibe "(Simulação)" e ServicesPage traduz ações para português claro', () => {
    const traySource = readFileSync(resolve('src/main/tray.ts'), 'utf8');
    expect(traySource).not.toContain('Otimizações (Simulação)');

    const servicesPageSource = readFileSync(resolve('src/renderer/pages/ServicesPage.tsx'), 'utf8');
    expect(servicesPageSource).not.toMatch(/<strong>\{pendingAction\.action\}<\/strong>/);
  });

  it('Aviso de "Resultado desconhecido" dispensado persiste após reabrir e mantém o registro no Histórico', () => {
    const dir = makeTempDir('coreshift-e7-maint-');
    const db = new CoreDatabase(join(dir, 'maint.sqlite'));
    const oldTs = Date.now() - 90 * 24 * 60 * 60 * 1000;
    db.recordMaintenanceRunStart({
      id: 'run-old-1',
      runId: 'batch-old-1',
      opId: 'sfc',
      title: 'SFC /scannow',
      command: 'sfc /scannow',
      targetDrive: 'C:',
      volumeIdShort: 'VOL1',
      isAdmin: true,
      startedAt: oldTs
    });
    db.reconcileInterruptedMaintenanceRuns();

    const fakeHw = { getSystemInfo: async () => ({}) } as unknown as ConstructorParameters<typeof SystemMaintenanceService>[0];
    const fakeNet = { flushDns: async () => ({ ok: true, message: '' }) } as unknown as ConstructorParameters<typeof SystemMaintenanceService>[1];
    const fakeCleanup = {} as unknown as ConstructorParameters<typeof SystemMaintenanceService>[2];

    const svc1 = new SystemMaintenanceService(fakeHw, fakeNet, fakeCleanup, db);
    expect(svc1.getUnacknowledgedUnknownCount()).toBe(1);

    // Usuário dispensa o aviso
    svc1.acknowledgeUnknownResults();

    // Nova instância (simula reabrir o app): aviso continua dispensado, mas registro permanece no Histórico!
    const svc2 = new SystemMaintenanceService(fakeHw, fakeNet, fakeCleanup, db);
    expect(svc2.getUnacknowledgedUnknownCount()).toBe(0);
    expect(svc2.listHistory(50).some((r) => r.id === 'run-old-1' && r.status === 'unknown-result')).toBe(true);

    db.close();
  });
});
