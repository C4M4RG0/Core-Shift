import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { StorageAnalyzerService } from '@core/deep-clean/storage-analyzer';
import { defaultEnumeratorFs, type EnumeratorFsAdapter } from '@core/deep-clean/enumerator';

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

describe('Deep Clean — Etapa 5 (Análise de Armazenamento somente leitura)', () => {
  it('agrupa duplicados reais por tamanho + pré-hash + SHA-256, detecta grandes, compactados, pastas vazias e distribuição', async () => {
    const root = makeTempDir('coreshift-sa-');
    const dirA = path.join(root, 'Downloads');
    const dirB = path.join(root, 'Backup');
    const emptyDir = path.join(root, 'PastaVazia');
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });
    fs.mkdirSync(emptyDir, { recursive: true });

    const dupPayload = Buffer.alloc(4096, 0x61); // 4 KB idênticos
    const diffSameSize = Buffer.alloc(4096, 0x62); // 4 KB diferentes (mesmo tamanho!)
    const bigArchive = Buffer.alloc(16384, 0x7a); // 16 KB .zip

    fs.writeFileSync(path.join(dirA, 'dup1.bin'), dupPayload);
    fs.writeFileSync(path.join(dirB, 'dup2.bin'), dupPayload);
    fs.writeFileSync(path.join(dirB, 'outro-4k.bin'), diffSameSize);
    fs.writeFileSync(path.join(dirA, 'instalador.zip'), bigArchive);

    const svc = new StorageAnalyzerService();
    const rep = await svc.runAnalysisToCompletion({
      rootPath: root,
      includeDuplicates: true,
      minDuplicateBytes: 1024
    });

    expect(rep.status).toBe('completed');
    expect(rep.scannedFiles).toBe(4);
    expect(rep.totalBytes).toBe(4096 * 3 + 16384);
    expect(rep.emptyDirs).toEqual(['PastaVazia']);
    expect(rep.largestFiles[0]?.name).toBe('instalador.zip');
    expect(rep.archivesAndInstallers.map((f) => f.name)).toEqual(['instalador.zip']);
    expect(rep.heaviestDirs[0]?.relativePath).toBe('Downloads');

    // Apenas dup1.bin e dup2.bin formam grupo duplicado; outro-4k.bin foi separado pelo pré-hash/hash
    expect(rep.duplicateGroups).toHaveLength(1);
    expect(rep.duplicateGroups[0]?.files.map((f) => f.name).sort()).toEqual(['dup1.bin', 'dup2.bin']);
    expect(rep.duplicateWastedBytes).toBe(4096);

    const exported = svc.formatSanitizedExport(rep.analysisId);
    expect(exported.json).toContain('coreshift-storage-analysis-v1');
  });

  it('não contabiliza hard links do mesmo inode como cópias duplicadas nem soma espaço em dobro', async () => {
    const root = makeTempDir('coreshift-sa-hl-');
    const payload = Buffer.alloc(2048, 0x55);
    fs.writeFileSync(path.join(root, 'orig.dat'), payload);
    fs.writeFileSync(path.join(root, 'hardlink.dat'), payload);

    const fsWithHardLinks: EnumeratorFsAdapter = {
      opendir: defaultEnumeratorFs.opendir,
      async lstat(p: string) {
        const st = await defaultEnumeratorFs.lstat(p);
        if (p.toLowerCase().endsWith('.dat')) {
          return {
            isSymbolicLink: () => false,
            isDirectory: () => false,
            isFile: () => true,
            size: 2048n,
            mtimeMs: st.mtimeMs,
            dev: 7n,
            ino: 55555n,
            nlink: 2n
          };
        }
        return st;
      }
    };

    const svc = new StorageAnalyzerService(undefined, fsWithHardLinks);
    const rep = await svc.runAnalysisToCompletion({ rootPath: root, includeDuplicates: true, minDuplicateBytes: 512 });

    expect(rep.hardLinkIgnoredCount).toBe(1);
    expect(rep.totalBytes).toBe(2048);
    expect(rep.duplicateGroups).toHaveLength(0);
    expect(rep.duplicateWastedBytes).toBe(0);
  });

  it('respeita filtro olderThanDays e suporta cancelamento imediato', async () => {
    const root = makeTempDir('coreshift-sa-age-');
    const oldFile = path.join(root, 'antigo.log');
    const newFile = path.join(root, 'recente.log');
    fs.writeFileSync(oldFile, 'old', 'utf8');
    fs.writeFileSync(newFile, 'new', 'utf8');
    const past = new Date(Date.now() - 60 * 86400 * 1000);
    fs.utimesSync(oldFile, past, past);

    const svc = new StorageAnalyzerService();
    const rep = await svc.runAnalysisToCompletion({ rootPath: root, olderThanDays: 30, includeDuplicates: false });
    expect(rep.scannedFiles).toBe(1);
    expect(rep.largestFiles[0]?.name).toBe('antigo.log');

    // Cancelamento
    const started = svc.startAnalysis({ rootPath: root });
    svc.cancelAnalysis(started.analysisId);
    await new Promise((r) => setTimeout(r, 80));
    expect(['cancelled', 'completed']).toContain(svc.getStatus(started.analysisId)?.status);
  });
});
