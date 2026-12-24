import { existsSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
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
  const root = makeTempDir('coreshift-dup-e3-v213-');
  const dbDir = makeTempDir('coreshift-dup-e3-db-');
  const qDir = makeTempDir('coreshift-dup-e3-q-');
  const db = new CoreDatabase(join(dbDir, 'test.sqlite'));
  const quarantine = new QuarantineManager(db, qDir);
  const duplicates = new DuplicatesService(undefined, qDir);
  return { root, qDir, db, quarantine, duplicates };
}

function byNameConfig(roots: string[], qDir: string): DuplicateScanConfig {
  return {
    roots,
    excludedDirs: [qDir],
    criteria: {
      nameMode: 'exact',
      ignoreExtension: false,
      typeMode: 'off',
      useExtensionEquivalences: true,
      dateSource: 'modified',
      dateTolerance: 'ignore',
      sameSize: false,
      sameContent: false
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

describe('v2.1.3 Etapa 3 — Duplicados: remoção confirmada de cópias idênticas mantendo arquivo diferente', () => {
  it('grupo A, B (idênticos) e C (diferente): sem confirmação nada é movido; com confirmação A e B vão para quarentena e C permanece', async () => {
    const { root, qDir, db, quarantine, duplicates } = makeEnv();
    const dA = join(root, 'pastaA');
    const dB = join(root, 'pastaB');
    const dC = join(root, 'pastaC');
    mkdirSync(dA);
    mkdirSync(dB);
    mkdirSync(dC);

    const fileA = join(dA, 'doc.txt');
    const fileB = join(dB, 'doc.txt');
    const fileC = join(dC, 'doc.txt');
    writeFileSync(fileA, 'CONTEUDO-AB-IDENTICO', 'utf8');
    writeFileSync(fileB, 'CONTEUDO-AB-IDENTICO', 'utf8');
    writeFileSync(fileC, 'CONTEUDO-C-DIFERENTE-01', 'utf8');

    const { progress, groups } = await duplicates.runScanAndWait(byNameConfig([root], qDir));
    expect(groups).toHaveLength(1);
    const g = groups[0]!;
    expect(g.contentMatch).toBe('partial');

    const entryA = g.files.find((f) => f.path === fileA)!;
    const entryB = g.files.find((f) => f.path === fileB)!;
    expect(entryA.sha256).toBeTruthy();
    expect(entryA.sha256).toBe(entryB.sha256);

    const removal = new DuplicatesRemovalService(db, duplicates, quarantine, async () => {});

    // Prévia pede confirmação de conteúdo diferente
    const preview = removal.previewRemoval(progress.sessionId, [entryA.id, entryB.id]);
    expect(preview.requiresContentConfirmation).toBe(true);
    expect(preview.filesWithoutIdenticalKeptCopy.map((f) => f.id).sort()).toEqual([entryA.id, entryB.id].sort());

    // Sem confirmação explícita, processo principal recusa e nada é movido
    await expect(
      removal.removeSelected({
        sessionId: progress.sessionId,
        fileIds: [entryA.id, entryB.id],
        mode: 'quarantine',
        confirmed: true
      })
    ).rejects.toThrow(/DIFFERENT_CONTENT_CONFIRMATION_REQUIRED/i);
    expect(existsSync(fileA)).toBe(true);
    expect(existsSync(fileB)).toBe(true);
    expect(existsSync(fileC)).toBe(true);

    // Com confirmação explícita, A e B são movidos para quarentena e C permanece intacto
    const execRes = await removal.removeSelected({
      sessionId: progress.sessionId,
      fileIds: [entryA.id, entryB.id],
      mode: 'quarantine',
      confirmed: true,
      confirmDifferentContent: true
    });
    expect(execRes.movedCount).toBe(2);
    expect(execRes.skippedChanged).toHaveLength(0);
    expect(existsSync(fileA)).toBe(false);
    expect(existsSync(fileB)).toBe(false);
    expect(existsSync(fileC)).toBe(true);
    db.close();
  });

  it('grupo A, B e C com C apagado ou alterado (mesmo tamanho/mtime): nada é movido e motivo indica que nenhum mantido está íntegro', async () => {
    // 1) C apagado
    {
      const { root, qDir, db, quarantine, duplicates } = makeEnv();
      const dA = join(root, 'pA');
      const dB = join(root, 'pB');
      const dC = join(root, 'pC');
      mkdirSync(dA);
      mkdirSync(dB);
      mkdirSync(dC);

      const fileA = join(dA, 'doc.txt');
      const fileB = join(dB, 'doc.txt');
      const fileC = join(dC, 'doc.txt');
      writeFileSync(fileA, 'CONTEUDO-AB', 'utf8');
      writeFileSync(fileB, 'CONTEUDO-AB', 'utf8');
      writeFileSync(fileC, 'CONTEUDO-C-UNICO', 'utf8');

      const { progress, groups } = await duplicates.runScanAndWait(byNameConfig([root], qDir));
      const g = groups[0]!;
      const entryA = g.files.find((f) => f.path === fileA)!;
      const entryB = g.files.find((f) => f.path === fileB)!;

      unlinkSync(fileC);

      const removal = new DuplicatesRemovalService(db, duplicates, quarantine, async () => {});
      const res = await removal.removeSelected({
        sessionId: progress.sessionId,
        fileIds: [entryA.id, entryB.id],
        mode: 'quarantine',
        confirmed: true,
        confirmDifferentContent: true
      });
      expect(res.movedCount).toBe(0);
      expect(existsSync(fileA)).toBe(true);
      expect(existsSync(fileB)).toBe(true);
      expect(res.skippedChanged[0]?.reason).toMatch(/nenhum arquivo mantido do grupo está íntegro/i);
      db.close();
    }

    // 2) C alterado mantendo mesmo tamanho e mtime (detectado pelo SHA-256 registrado de C)
    {
      const { root, qDir, db, quarantine, duplicates } = makeEnv();
      const dA = join(root, 'pA');
      const dB = join(root, 'pB');
      const dC = join(root, 'pC');
      mkdirSync(dA);
      mkdirSync(dB);
      mkdirSync(dC);

      const fileA = join(dA, 'doc.txt');
      const fileB = join(dB, 'doc.txt');
      const fileC = join(dC, 'doc.txt');
      writeFileSync(fileA, 'CONTEUDO-AB-111', 'utf8');
      writeFileSync(fileB, 'CONTEUDO-AB-111', 'utf8');
      writeFileSync(fileC, 'CONTEUDO-C-0001', 'utf8');

      const { progress, groups } = await duplicates.runScanAndWait(byNameConfig([root], qDir));
      const g = groups[0]!;
      const entryA = g.files.find((f) => f.path === fileA)!;
      const entryB = g.files.find((f) => f.path === fileB)!;
      const entryC = g.files.find((f) => f.path === fileC)!;

      // Altera conteúdo de C preservando tamanho e mtime
      writeFileSync(fileC, 'CONTEUDO-C-9999', 'utf8');
      const origSec = entryC.mtimeMs / 1000;
      utimesSync(fileC, origSec, origSec);

      const removal = new DuplicatesRemovalService(db, duplicates, quarantine, async () => {});
      const res = await removal.removeSelected({
        sessionId: progress.sessionId,
        fileIds: [entryA.id, entryB.id],
        mode: 'quarantine',
        confirmed: true,
        confirmDifferentContent: true
      });
      expect(res.movedCount).toBe(0);
      expect(existsSync(fileA)).toBe(true);
      expect(existsSync(fileB)).toBe(true);
      expect(res.skippedChanged[0]?.reason).toMatch(/nenhum arquivo mantido do grupo está íntegro/i);
      db.close();
    }
  });

  it('cópia idêntica mantida na prévia que some depois: nada é movido (mesmo com confirmDifferentContent=true) e motivo diferencia cópia idêntica', async () => {
    const { root, qDir, db, quarantine, duplicates } = makeEnv();
    const dA = join(root, 'pA');
    const dB = join(root, 'pB');
    const dC = join(root, 'pC');
    mkdirSync(dA);
    mkdirSync(dB);
    mkdirSync(dC);

    const fileA = join(dA, 'doc.txt');
    const fileB = join(dB, 'doc.txt');
    const fileC = join(dC, 'doc.txt');
    writeFileSync(fileA, 'CONTEUDO-AB', 'utf8');
    writeFileSync(fileB, 'CONTEUDO-AB', 'utf8');
    writeFileSync(fileC, 'CONTEUDO-C-DIFERENTE', 'utf8');

    const { progress, groups } = await duplicates.runScanAndWait(byNameConfig([root], qDir));
    const g = groups[0]!;
    const entryA = g.files.find((f) => f.path === fileA)!;

    // Marca só A (então B é a cópia idêntica mantida na prévia); B some antes da execução
    unlinkSync(fileB);

    const removal = new DuplicatesRemovalService(db, duplicates, quarantine, async () => {});
    const res = await removal.removeSelected({
      sessionId: progress.sessionId,
      fileIds: [entryA.id],
      mode: 'quarantine',
      confirmed: true,
      confirmDifferentContent: true
    });

    expect(res.movedCount).toBe(0);
    expect(existsSync(fileA)).toBe(true);
    expect(res.skippedChanged[0]?.reason).toMatch(/cópia idêntica mantida sumiu ou mudou/i);
    db.close();
  });
});
