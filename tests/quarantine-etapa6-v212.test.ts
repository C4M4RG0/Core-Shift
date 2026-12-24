import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { copyFile, lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuarantineManager, type QuarantineFsOps } from '@core/deep-clean/quarantine-manager';
import { CoreDatabase } from '@core/storage/database';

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

describe('v2.1.2 Etapa 6 — Quarentena: streaming >2 GiB, EXDEV seguro, >300 itens e textos reais', () => {
  it('move e restaura arquivo temporário acima de 2 GiB em fluxo sem chamar readFile (memória constante)', async () => {
    const workDir = makeTempDir('coreshift-q-2gb-');
    const qDir = join(workDir, 'quarantine');
    const bigFile = join(workDir, 'big-sparse.bin');
    const sizeOver2GiB = 2 * 1024 * 1024 * 1024 + 4096; // 2 GiB + 4 KiB

    // Cria arquivo grande esparso/truncado no diretório temporário
    const fh = await open(bigFile, 'w');
    try {
      await fh.truncate(sizeOver2GiB);
    } finally {
      await fh.close();
    }

    const db = new CoreDatabase(':memory:');
    // Garante que readFile NUNCA é chamado (prova streaming em vez de carregar em RAM)
    const noReadFileFs: QuarantineFsOps = {
      mkdir,
      rename,
      copyFile,
      unlink,
      lstat,
      readFile: (async () => {
        throw new Error('SHOULD_NOT_CALL_READFILE');
      }) as unknown as QuarantineFsOps['readFile']
    };

    const mgr = new QuarantineManager(db, qDir, undefined, noReadFileFs);
    const item = await mgr.quarantineFile({
      planId: 'plan-2gb',
      ruleId: 'test-2gb',
      originalPath: bigFile,
      fileName: 'big-sparse.bin',
      sizeBytes: sizeOver2GiB
    });

    expect(item.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(existsSync(bigFile)).toBe(false);
    expect(existsSync(item.quarantinePath)).toBe(true);

    const restored = await mgr.restoreItem(item.id, false);
    expect(restored.restored).toBe(true);
    expect(existsSync(bigFile)).toBe(true);
    expect(existsSync(item.quarantinePath)).toBe(false);
    db.close();
  }, 90000);

  it('entre volumes simulados (EXDEV): protege original contra cópia corrompida, falta de espaço e falha no banco', async () => {
    const workDir = makeTempDir('coreshift-q-exdev-');
    const qDir = join(workDir, 'quarantine');

    // 1. Cópia corrompida em EXDEV -> apaga só a cópia e preserva original intacto
    {
      const orig = join(workDir, 'orig-corrupt.txt');
      writeFileSync(orig, 'conteudo-original-integro', 'utf8');
      const db = new CoreDatabase(':memory:');
      const exdevCorruptFs: QuarantineFsOps = {
        mkdir,
        unlink,
        lstat,
        readFile: (async () => {
          throw new Error('SHOULD_NOT_CALL_READFILE');
        }) as unknown as QuarantineFsOps['readFile'],
        rename: async () => {
          throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' });
        },
        copyFile: async (_src, dest) => {
          writeFileSync(String(dest), 'CORROMPIDO-NA-COPIA', 'utf8');
        }
      };

      const mgr = new QuarantineManager(db, qDir, undefined, exdevCorruptFs, async () => 10_000_000);
      await expect(
        mgr.quarantineFile({
          planId: 'p-corrupt',
          ruleId: 'r1',
          originalPath: orig,
          fileName: 'orig-corrupt.txt',
          sizeBytes: 25
        })
      ).rejects.toThrow(/SHA-256|integridade|corrompida/i);

      expect(existsSync(orig)).toBe(true);
      expect(readFileSync(orig, 'utf8')).toBe('conteudo-original-integro');
      db.close();
    }

    // 2. Falta de espaço livre no destino em EXDEV -> recusa sem copiar e preserva original
    {
      const orig = join(workDir, 'orig-nospace.txt');
      writeFileSync(orig, 'conteudo-1234567890', 'utf8');
      const db = new CoreDatabase(':memory:');
      const copySpy = vi.fn(copyFile);
      const exdevNoSpaceFs: QuarantineFsOps = {
        mkdir,
        unlink,
        lstat,
        readFile: (async () => {
          throw new Error('SHOULD_NOT_CALL_READFILE');
        }) as unknown as QuarantineFsOps['readFile'],
        rename: async () => {
          throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' });
        },
        copyFile: copySpy
      };

      const mgr = new QuarantineManager(db, qDir, undefined, exdevNoSpaceFs, async () => 5); // apenas 5 bytes livres
      await expect(
        mgr.quarantineFile({
          planId: 'p-nospace',
          ruleId: 'r1',
          originalPath: orig,
          fileName: 'orig-nospace.txt',
          sizeBytes: 19
        })
      ).rejects.toThrow(/espaço livre insuficiente/i);

      expect(copySpy).not.toHaveBeenCalled();
      expect(existsSync(orig)).toBe(true);
      db.close();
    }

    // 3. Falha no banco após mover -> devolve arquivo ao caminho original (sem órfão na quarentena)
    {
      const orig = join(workDir, 'orig-dbfail.txt');
      writeFileSync(orig, 'conteudo-db-fail', 'utf8');
      const db = new CoreDatabase(':memory:');
      vi.spyOn(db, 'insertQuarantineItem').mockImplementationOnce(() => {
        throw new Error('SQLITE_IOERR');
      });

      const mgr = new QuarantineManager(db, qDir);
      await expect(
        mgr.quarantineFile({
          planId: 'p-dbfail',
          ruleId: 'r1',
          originalPath: orig,
          fileName: 'orig-dbfail.txt',
          sizeBytes: 16
        })
      ).rejects.toThrow(/SQLITE_IOERR/);

      expect(existsSync(orig)).toBe(true);
      expect(readFileSync(orig, 'utf8')).toBe('conteudo-db-fail');
      db.close();
    }
  });

  it('com 320 itens ativos, calcula COUNT e SUM reais no banco e pagina a lista corretamente', () => {
    const db = new CoreDatabase(':memory:');
    const now = Date.now();
    for (let i = 0; i < 320; i++) {
      db.insertQuarantineItem({
        id: `q-item-${i}`,
        planId: 'plan-320',
        ruleId: 'r1',
        originalPath: `C:\\Temp\\f-${i}.tmp`,
        quarantinePath: `C:\\Quarantine\\f-${i}.qbin`,
        fileName: `f-${i}.tmp`,
        sizeBytes: 1000,
        sha256: 'a'.repeat(64),
        createdAt: now + i,
        expiresAt: now + 14 * 86400_000
      });
    }

    const mgr = new QuarantineManager(db, 'C:\\Quarantine');
    const page1 = mgr.listSummary(1, 50);
    expect(page1.activeCount).toBe(320);
    expect(page1.occupiedBytes).toBe(320_000);
    expect(page1.items).toHaveLength(50);
    expect(page1.page).toBe(1);
    expect(page1.totalPages).toBe(7);

    const page7 = mgr.listSummary(7, 50);
    expect(page7.activeCount).toBe(320);
    expect(page7.occupiedBytes).toBe(320_000);
    expect(page7.items).toHaveLength(20);
    db.close();
  });

  it('interface usa textos honestos de espaço para quarentena/Lixeira e corrige texto de 14 dias sem exclusão automática', () => {
    const dupTabSrc = readFileSync(
      resolve(process.cwd(), 'src/renderer/components/duplicates/DuplicatesTab.tsx'),
      'utf8'
    );
    const dupHistSrc = readFileSync(
      resolve(process.cwd(), 'src/renderer/components/history/DuplicateRemovalsHistorySection.tsx'),
      'utf8'
    );
    const reviewPanelSrc = readFileSync(
      resolve(process.cwd(), 'src/renderer/components/deep-clean/DeepCleanPlanReviewPanel.tsx'),
      'utf8'
    );
    const secondaryPanelsSrc = readFileSync(
      resolve(process.cwd(), 'src/renderer/components/deep-clean/DeepCleanSecondaryPanels.tsx'),
      'utf8'
    );

    expect(dupTabSrc).toContain('Espaço a liberar após esvaziar a quarentena');
    expect(dupTabSrc).toContain('Espaço a liberar após esvaziar a Lixeira');
    expect(dupTabSrc).toContain('Gerenciar quarentena');

    expect(dupHistSrc).toContain('Espaço a liberar após esvaziar a quarentena');
    expect(dupHistSrc).toContain('Espaço a liberar após esvaziar a Lixeira');

    expect(reviewPanelSrc).not.toContain('recuperável por 14 dias');
    expect(reviewPanelSrc).toMatch(/até.*esvaziar/i);
    expect(secondaryPanelsSrc).toContain('Mais de 14 dias');
  });
});
