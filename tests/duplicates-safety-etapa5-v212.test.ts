import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { QuarantineManager } from '@core/deep-clean/quarantine-manager';
import { DuplicatesRemovalService } from '@core/duplicates/duplicates-removal-service';
import { DuplicatesService } from '@core/duplicates/duplicates-service';
import { CoreDatabase } from '@core/storage/database';
import type { DuplicateScanConfig } from '@shared/types/duplicates';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeEnv() {
  const root = makeTempDir('coreshift-dup-e5-');
  const dbDir = makeTempDir('coreshift-dup-e5-db-');
  const qDir = makeTempDir('coreshift-dup-e5-q-');
  const db = new CoreDatabase(join(dbDir, 'test.sqlite'));
  const quarantine = new QuarantineManager(db, qDir);
  const duplicates = new DuplicatesService(undefined, qDir);
  return { root, qDir, db, quarantine, duplicates };
}

function defaultConfig(roots: string[], qDir: string, byContent = true): DuplicateScanConfig {
  return {
    roots,
    excludedDirs: [qDir],
    criteria: {
      nameMode: byContent ? 'off' : 'exact',
      ignoreExtension: false,
      typeMode: 'off',
      useExtensionEquivalences: true,
      dateSource: 'modified',
      dateTolerance: 'ignore',
      sameSize: false,
      sameContent: byContent
    },
    filters: {
      includeHiddenOrSystem: false
    }
  };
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

describe('v2.1.2 Etapa 5 — Duplicados: cópia mantida, resumo completo, parcial e gravação incremental', () => {
  it('pula arquivo sem mover quando a cópia mantida foi apagada, alterada ou trocada por link/pasta', async () => {
    // 1. Cópia mantida apagada
    {
      const { root, qDir, db, quarantine, duplicates } = makeEnv();
      const fileKeep = join(root, 'keep.txt');
      const fileMove = join(root, 'move.txt');
      writeFileSync(fileKeep, 'conteudo-identico-123456', 'utf8');
      writeFileSync(fileMove, 'conteudo-identico-123456', 'utf8');

      const { progress, groups } = await duplicates.runScanAndWait(defaultConfig([root], qDir, true));
      const moveEntry = groups[0]!.files.find((f) => f.path === fileMove)!;

      unlinkSync(fileKeep);

      const removal = new DuplicatesRemovalService(db, duplicates, quarantine, async () => {});
      const res = await removal.removeSelected({
        sessionId: progress.sessionId,
        fileIds: [moveEntry.id],
        mode: 'quarantine',
        confirmed: true
      });

      expect(res.movedCount).toBe(0);
      expect(existsSync(fileMove)).toBe(true);
      expect(res.skippedChanged[0]?.reason).toMatch(/A cópia que seria mantida não existe mais ou foi alterada/i);
      db.close();
    }

    // 2. Cópia mantida alterada
    {
      const { root, qDir, db, quarantine, duplicates } = makeEnv();
      const fileKeep = join(root, 'keep.txt');
      const fileMove = join(root, 'move.txt');
      writeFileSync(fileKeep, 'conteudo-identico-123456', 'utf8');
      writeFileSync(fileMove, 'conteudo-identico-123456', 'utf8');

      const { progress, groups } = await duplicates.runScanAndWait(defaultConfig([root], qDir, true));
      const moveEntry = groups[0]!.files.find((f) => f.path === fileMove)!;

      writeFileSync(fileKeep, 'CONTEUDO-ALTERADO-999999', 'utf8');

      const removal = new DuplicatesRemovalService(db, duplicates, quarantine, async () => {});
      const res = await removal.removeSelected({
        sessionId: progress.sessionId,
        fileIds: [moveEntry.id],
        mode: 'quarantine',
        confirmed: true
      });

      expect(res.movedCount).toBe(0);
      expect(existsSync(fileMove)).toBe(true);
      expect(res.skippedChanged[0]?.reason).toMatch(/A cópia que seria mantida não existe mais ou foi alterada/i);
      db.close();
    }

    // 3. Cópia mantida trocada por link simbólico / junção (não é arquivo comum)
    {
      const { root, qDir, db, quarantine, duplicates } = makeEnv();
      const targetDir = makeTempDir('coreshift-dup-link-target-');
      const fileKeep = join(root, 'keep.txt');
      const fileMove = join(root, 'move.txt');
      writeFileSync(fileKeep, 'conteudo-identico-123456', 'utf8');
      writeFileSync(fileMove, 'conteudo-identico-123456', 'utf8');

      const { progress, groups } = await duplicates.runScanAndWait(defaultConfig([root], qDir, true));
      const moveEntry = groups[0]!.files.find((f) => f.path === fileMove)!;

      unlinkSync(fileKeep);
      try {
        symlinkSync(targetDir, fileKeep, 'junction');
      } catch {
        mkdirSync(fileKeep);
      }

      const removal = new DuplicatesRemovalService(db, duplicates, quarantine, async () => {});
      const res = await removal.removeSelected({
        sessionId: progress.sessionId,
        fileIds: [moveEntry.id],
        mode: 'quarantine',
        confirmed: true
      });

      expect(res.movedCount).toBe(0);
      expect(existsSync(fileMove)).toBe(true);
      expect(res.skippedChanged[0]?.reason).toMatch(/A cópia que seria mantida não existe mais ou foi alterada/i);
      db.close();
    }
  });

  it('grupo com 3 arquivos onde 1 das 2 cópias mantidas sumiu ainda move o selecionado usando a cópia intacta restante', async () => {
    const { root, qDir, db, quarantine, duplicates } = makeEnv();
    const f1 = join(root, 'a.txt');
    const f2 = join(root, 'b.txt');
    const f3 = join(root, 'c.txt');
    writeFileSync(f1, 'mesmo-conteudo-3x', 'utf8');
    writeFileSync(f2, 'mesmo-conteudo-3x', 'utf8');
    writeFileSync(f3, 'mesmo-conteudo-3x', 'utf8');

    const { progress, groups } = await duplicates.runScanAndWait(defaultConfig([root], qDir, true));
    const entry3 = groups[0]!.files.find((f) => f.path === f3)!;

    unlinkSync(f1);

    const removal = new DuplicatesRemovalService(db, duplicates, quarantine, async () => {});
    const res = await removal.removeSelected({
      sessionId: progress.sessionId,
      fileIds: [entry3.id],
      mode: 'quarantine',
      confirmed: true
    });

    expect(res.movedCount).toBe(1);
    expect(existsSync(f3)).toBe(false);
    expect(existsSync(f2)).toBe(true);
    db.close();
  });

  it('seleção em duas páginas retorna resumo completo no processo principal incluindo grupos fora da página e grupos parcialmente idênticos', async () => {
    const { root, qDir, db, quarantine, duplicates } = makeEnv();
    const d1 = join(root, 'pasta1');
    const d2 = join(root, 'pasta2');
    const d3 = join(root, 'pasta3');
    mkdirSync(d1);
    mkdirSync(d2);
    mkdirSync(d3);

    writeFileSync(join(d1, 'fotoA.jpg'), 'IDENTICO-AAA', 'utf8');
    writeFileSync(join(d2, 'fotoA.jpg'), 'IDENTICO-AAA', 'utf8');

    writeFileSync(join(d1, 'fotoB.jpg'), 'PARCIAL-IGUAL', 'utf8');
    writeFileSync(join(d2, 'fotoB.jpg'), 'PARCIAL-IGUAL', 'utf8');
    writeFileSync(join(d3, 'fotoB.jpg'), 'PARCIAL-UNICO-DIF', 'utf8');

    const { progress, groups } = await duplicates.runScanAndWait(defaultConfig([root], qDir, false));

    const page1 = duplicates.getPage({ sessionId: progress.sessionId, page: 1, pageSize: 1 });
    expect(page1.totalPages).toBe(2);

    const gA = groups.find((g) => g.primaryName === 'fotoA.jpg')!;
    const gB = groups.find((g) => g.primaryName === 'fotoB.jpg')!;
    expect(gB.contentMatch).toBe('partial');

    const selA = gA.files[0]!;
    const selBUnique = gB.files.find((f) => f.path === join(d3, 'fotoB.jpg'))!;

    const removal = new DuplicatesRemovalService(db, duplicates, quarantine, async () => {});
    const preview = removal.previewRemoval(progress.sessionId, [selA.id, selBUnique.id]);

    expect(preview.totalSelectedFiles).toBe(2);
    expect(preview.totalGroups).toBe(2);
    expect(preview.affectedGroups).toHaveLength(2);
    expect(preview.requiresContentConfirmation).toBe(true);
    expect(preview.filesWithoutIdenticalKeptCopy.map((f) => f.id)).toEqual([selBUnique.id]);

    await expect(
      removal.removeSelected({
        sessionId: progress.sessionId,
        fileIds: [selA.id, selBUnique.id],
        mode: 'quarantine',
        confirmed: true
      })
    ).rejects.toThrow(/DIFFERENT_CONTENT_CONFIRMATION_REQUIRED/i);
    expect(existsSync(selA.path)).toBe(true);
    expect(existsSync(selBUnique.path)).toBe(true);

    const execRes = await removal.removeSelected({
      sessionId: progress.sessionId,
      fileIds: [selA.id, selBUnique.id],
      mode: 'quarantine',
      confirmed: true,
      confirmDifferentContent: true
    });
    expect(execRes.movedCount).toBe(2);
    db.close();
  });

  it('grava lote incrementalmente a cada arquivo movido: interrupção no meio preserva os arquivos já movidos no Histórico', async () => {
    const { root, qDir, db, quarantine, duplicates } = makeEnv();
    const d1 = join(root, 'p1');
    const d2 = join(root, 'p2');
    mkdirSync(d1);
    mkdirSync(d2);

    writeFileSync(join(d1, 'item1.txt'), 'conteudo-grupo-1', 'utf8');
    writeFileSync(join(d2, 'item1.txt'), 'conteudo-grupo-1', 'utf8');
    writeFileSync(join(d1, 'item2.txt'), 'conteudo-grupo-2', 'utf8');
    writeFileSync(join(d2, 'item2.txt'), 'conteudo-grupo-2', 'utf8');

    const { progress, groups } = await duplicates.runScanAndWait(defaultConfig([root], qDir, true));
    const f1 = groups[0]!.files[0]!;
    const f2 = groups[1]!.files[0]!;

    // Verifica durante o 2º arquivo que o 1º já foi gravado no banco com integridade válida
    let persistedMidBatchCount = 0;
    let persistedMidBatchIntegrity = false;
    let callCount = 0;
    const removal = new DuplicatesRemovalService(db, duplicates, quarantine, async (p) => {
      callCount += 1;
      if (callCount === 1) {
        unlinkSync(p);
        return;
      }
      const midBatches = removal.listBatches(10);
      persistedMidBatchCount = midBatches[0]?.itemCount ?? 0;
      persistedMidBatchIntegrity = Boolean(midBatches[0]?.integrityOk);
      throw new Error('INTERRUPTED_MID_BATCH');
    });

    const res = await removal.removeSelected({
      sessionId: progress.sessionId,
      fileIds: [f1.id, f2.id],
      mode: 'trash',
      confirmed: true
    });

    expect(persistedMidBatchCount).toBe(1);
    expect(persistedMidBatchIntegrity).toBe(true);
    expect(res.movedCount).toBe(1);
    expect(res.errors).toHaveLength(1);
    const batches = removal.listBatches(10);
    expect(batches).toHaveLength(1);
    expect(batches[0]!.itemCount).toBe(1);
    expect(batches[0]!.integrityOk).toBe(true);
    db.close();
  });
});
