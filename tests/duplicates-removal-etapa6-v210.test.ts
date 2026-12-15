import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { QuarantineManager } from '@core/deep-clean/quarantine-manager';
import { DuplicatesRemovalService } from '@core/duplicates/duplicates-removal-service';
import { DuplicatesService } from '@core/duplicates/duplicates-service';
import { CoreDatabase, LATEST_SCHEMA_VERSION } from '@core/storage/database';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'coreshift-dup-e6-'));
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

describe('v2.1.0 Etapa 6 — Remoção reversível dos duplicados e restauração', () => {
  it('move duplicado para quarentena, garante ao menos 1 arquivo mantido por grupo, trata colisão e restaura ao caminho original', async () => {
    const root = createTempDir();
    const scanDir = join(root, 'Fotos');
    const qDir = join(root, 'Quarentena');
    mkdirSync(scanDir);
    mkdirSync(qDir);

    const f1 = join(scanDir, 'foto.jpg');
    const f2 = join(scanDir, 'foto (1).jpg');
    writeFileSync(f1, 'conteudo-identico-foto-original');
    writeFileSync(f2, 'conteudo-identico-foto-original');

    const db = new CoreDatabase(':memory:');
    try {
      expect(db.schemaVersion).toBeGreaterThanOrEqual(11);
      expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(11);

      const dupSvc = new DuplicatesService(undefined, qDir);
      const qMgr = new QuarantineManager(db, qDir);
      const remSvc = new DuplicatesRemovalService(db, dupSvc, qMgr, async () => {});

      const { progress, groups } = await dupSvc.runScanAndWait({
        roots: [scanDir],
        excludedDirs: [qDir],
        criteria: {
          nameMode: 'ignore-copy-suffix',
          ignoreExtension: false,
          typeMode: 'same-extension',
          useExtensionEquivalences: true,
          dateSource: 'modified',
          dateTolerance: 'ignore',
          sameSize: false,
          sameContent: true
        },
        filters: { includeHiddenOrSystem: false }
      });

      expect(groups).toHaveLength(1);
      expect(groups[0]!.files).toHaveLength(2);

      // Envia TODOS os IDs do grupo -> processo principal garante que 1 arquivo permanece no disco!
      const allIds = groups[0]!.files.map((f) => f.id);
      const res = await remSvc.removeSelected({
        sessionId: progress.sessionId,
        fileIds: allIds,
        mode: 'quarantine',
        confirmed: true
      });

      expect(res.skippedGuardCount).toBe(1);
      expect(res.movedCount).toBe(1);
      expect(res.batchId).toBeTruthy();

      const surviving = [f1, f2].filter((p) => existsSync(p));
      const removedPath = [f1, f2].find((p) => !existsSync(p))!;
      expect(surviving).toHaveLength(1);
      expect(removedPath).toBeTruthy();

      // Verifica registro no SQLite v11 com integridade SHA-256
      const batches = remSvc.listBatches();
      expect(batches).toHaveLength(1);
      expect(batches[0]!.integrityOk).toBe(true);
      const batch = remSvc.getBatch(res.batchId!)!;
      const movedItem = batch.payload.items[0]!;
      expect(movedItem.originalPath).toBe(removedPath);

      // Colisão de nome na restauração: cria outro arquivo no caminho original
      writeFileSync(removedPath, 'outro-arquivo-no-caminho-original');
      const conflictRes = await remSvc.restoreItem(batch.id, movedItem.id, false);
      expect(conflictRes.restored).toBe(false);
      expect(conflictRes.conflict).toBe(true);
      expect(readFileSync(removedPath, 'utf8')).toBe('outro-arquivo-no-caminho-original');

      // Com confirmação explícita (overwrite: true) -> restaura com sucesso
      const restoredRes = await remSvc.restoreItem(batch.id, movedItem.id, true);
      expect(restoredRes.restored).toBe(true);
      expect(readFileSync(removedPath, 'utf8')).toBe('conteudo-identico-foto-original');

      const afterBatch = remSvc.getBatch(batch.id)!;
      expect(afterBatch.restoredCount).toBe(1);
      expect(afterBatch.integrityOk).toBe(true);
    } finally {
      db.close();
    }
  });

  it('pula arquivo alterado entre a varredura e a remoção (anti-TOCTOU) e registra Lixeira com orientação manual', async () => {
    const root = createTempDir();
    const scanDir = join(root, 'Docs');
    const qDir = join(root, 'Quarentena');
    mkdirSync(scanDir);
    mkdirSync(qDir);

    const a1 = join(scanDir, 'doc.txt');
    const a2 = join(scanDir, 'doc_copy.txt');
    const a3 = join(scanDir, 'doc (1).txt');
    writeFileSync(a1, 'conteudo-documento-original-123');
    writeFileSync(a2, 'conteudo-documento-original-123');
    writeFileSync(a3, 'conteudo-documento-original-123');

    const db = new CoreDatabase(':memory:');
    try {
      const dupSvc = new DuplicatesService(undefined, qDir);
      const qMgr = new QuarantineManager(db, qDir);
      const trashed: string[] = [];
      const remSvc = new DuplicatesRemovalService(db, dupSvc, qMgr, async (p) => {
        trashed.push(p);
        rmSync(p);
      });

      const { progress, groups } = await dupSvc.runScanAndWait({
        roots: [scanDir],
        excludedDirs: [qDir],
        criteria: {
          nameMode: 'ignore-copy-suffix',
          ignoreExtension: false,
          typeMode: 'same-extension',
          useExtensionEquivalences: false,
          dateSource: 'modified',
          dateTolerance: 'ignore',
          sameSize: false,
          sameContent: true
        },
        filters: { includeHiddenOrSystem: false }
      });

      const group = groups[0]!;
      const fileA2 = group.files.find((f) => f.path === a2)!;
      const fileA3 = group.files.find((f) => f.path === a3)!;

      // Altera a2 APÓS a varredura e ANTES da remoção
      writeFileSync(a2, 'conteudo-ALTERADO-apos-varredura-123456');

      const res = await remSvc.removeSelected({
        sessionId: progress.sessionId,
        fileIds: [fileA2.id, fileA3.id],
        mode: 'trash',
        confirmed: true
      });

      // a2 foi pulado e preservado; a3 foi enviado para a Lixeira
      expect(res.skippedChanged).toHaveLength(1);
      expect(res.skippedChanged[0]!.path).toBe(a2);
      expect(existsSync(a2)).toBe(true);
      expect(res.movedCount).toBe(1);
      expect(trashed).toEqual([a3]);

      // Tentativa de restaurar item da Lixeira retorna mensagem orientando a Lixeira do Windows
      const batch = remSvc.getBatch(res.batchId!)!;
      const trashRestore = await remSvc.restoreItem(batch.id, batch.payload.items[0]!.id, false);
      expect(trashRestore.restored).toBe(false);
      expect(trashRestore.message).toMatch(/Lixeira do Windows/i);
      expect(trashRestore.message).toContain(a3);
    } finally {
      db.close();
    }
  });
});
