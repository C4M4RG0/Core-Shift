import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DeepCleanSessionController } from '@core/deep-clean/session-controller';
import { defaultEnumeratorFs, type EnumeratorFsAdapter } from '@core/deep-clean/enumerator';
import {
  expandAuthorizedPath,
  isForbiddenRootPath,
  toExtendedWindowsPath
} from '@core/deep-clean/path-expander';
import type { DeepCleanRule } from '@shared/types/deep-clean';

const tmpDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function makeRule(overrides: Partial<DeepCleanRule> & { id: string; allowedRoots: string[] }): DeepCleanRule {
  return {
    name: overrides.id,
    description: `Regra de teste ${overrides.id}`,
    category: 'windows-temp',
    origin: 'coreshift-native',
    license: 'CoreShift-Internal',
    version: '1.0.0',
    validationState: 'verified',
    detectConditions: [],
    compatibility: { os: ['win10', 'win11'], minBuild: 19041 },
    includePatterns: ['**'],
    excludePatterns: [],
    minAgeHours: 0,
    requiresAdmin: false,
    risk: 'safe',
    sideEffects: 'Nenhum',
    recoveryMode: 'irreversible-confirm-required',
    recoveryNote: 'Temporário',
    maxDepth: 12,
    ...overrides
  };
}

describe('Deep Clean — Etapa 2 (Motor de varredura real em leitura)', () => {
  it('encontra arquivos reais sem modificar nenhum candidato e deduplica regras sobrepostas', async () => {
    const root = makeTempDir('coreshift-dc-overlap-');
    const f1 = path.join(root, 'cache.tmp');
    const f2 = path.join(root, 'sub', 'old.log');
    fs.mkdirSync(path.join(root, 'sub'), { recursive: true });
    fs.writeFileSync(f1, '1234567890', 'utf8'); // 10 bytes
    fs.writeFileSync(f2, 'abcde', 'utf8'); // 5 bytes
    const mtimeBefore = fs.statSync(f1).mtimeMs;

    const rules: DeepCleanRule[] = [
      makeRule({ id: 'rule.all', allowedRoots: ['%TEMP%'], includePatterns: ['**'] }),
      makeRule({ id: 'rule.tmp-only', allowedRoots: ['%TEMP%'], includePatterns: ['*.tmp'] })
    ];

    const ctrl = new DeepCleanSessionController(undefined, rules, () => ({ TEMP: root }));
    const session = await ctrl.runScanToCompletion({ mode: 'deep' });

    expect(session.status).toBe('completed');
    expect(session.matchedCandidates).toBe(2);
    expect(session.overlapDedupedCount).toBe(1);
    expect(session.totalLogicalBytes).toBe(15);
    expect(session.totalEstimatedReclaimableBytes).toBe(15);

    const page = ctrl.getPage({ sessionId: session.sessionId, limit: 10 });
    const tmpCand = page.items.find((i) => i.fileName === 'cache.tmp');
    expect(tmpCand?.matchedRuleIds.sort()).toEqual(['rule.all', 'rule.tmp-only']);

    // Garante que nenhum arquivo foi alterado ou excluído
    expect(fs.readFileSync(f1, 'utf8')).toBe('1234567890');
    expect(fs.statSync(f1).mtimeMs).toBe(mtimeBefore);
  });

  it('ignora reparse points / junções de diretório e nunca lista arquivos fora da raiz', async () => {
    const root = makeTempDir('coreshift-dc-root-');
    fs.writeFileSync(path.join(root, 'inside.tmp'), 'inside', 'utf8');
    const fakeJunction = path.join(root, 'linked-ext');
    fs.mkdirSync(fakeJunction);
    fs.writeFileSync(path.join(fakeJunction, 'secret.txt'), 'nao-ler', 'utf8');

    const fsWithReparse: EnumeratorFsAdapter = {
      opendir: defaultEnumeratorFs.opendir,
      async lstat(p: string) {
        const st = await defaultEnumeratorFs.lstat(p);
        if (p.toLowerCase().endsWith('linked-ext')) {
          return {
            isSymbolicLink: () => true,
            isDirectory: () => false,
            isFile: () => false,
            size: st.size,
            mtimeMs: st.mtimeMs,
            dev: st.dev,
            ino: st.ino,
            nlink: st.nlink
          };
        }
        return st;
      }
    };

    const rules = [makeRule({ id: 'rule.temp', allowedRoots: ['%TEMP%'] })];
    const ctrl = new DeepCleanSessionController(undefined, rules, () => ({ TEMP: root }), fsWithReparse);
    const session = await ctrl.runScanToCompletion({ mode: 'deep' });

    expect(session.reparseSkippedCount).toBeGreaterThanOrEqual(1);
    expect(session.matchedCandidates).toBe(1);

    const page = ctrl.getPage({ sessionId: session.sessionId, limit: 10 });
    expect(page.items.map((i) => i.fileName)).toEqual(['inside.tmp']);
    expect(fs.existsSync(path.join(fakeJunction, 'secret.txt'))).toBe(true);
  });

  it('separa tamanho lógico de estimativa recuperável quando há hard links e trata acesso negado', async () => {
    const root = makeTempDir('coreshift-dc-hardlink-');
    fs.writeFileSync(path.join(root, 'orig.tmp'), Buffer.alloc(1024, 0x41));
    fs.writeFileSync(path.join(root, 'copy-hardlink.tmp'), Buffer.alloc(1024, 0x41));
    fs.writeFileSync(path.join(root, 'locked.tmp'), Buffer.alloc(128, 0x42));

    const fsWithHardLinksAndLock: EnumeratorFsAdapter = {
      opendir: defaultEnumeratorFs.opendir,
      async lstat(p: string) {
        if (p.toLowerCase().endsWith('locked.tmp')) {
          const err = new Error('EACCES: permission denied') as NodeJS.ErrnoException;
          err.code = 'EACCES';
          throw err;
        }
        const st = await defaultEnumeratorFs.lstat(p);
        if (p.toLowerCase().endsWith('orig.tmp') || p.toLowerCase().endsWith('copy-hardlink.tmp')) {
          return {
            isSymbolicLink: () => false,
            isDirectory: () => false,
            isFile: () => true,
            size: 1024n,
            mtimeMs: st.mtimeMs,
            dev: 1n,
            ino: 99999n,
            nlink: 2n
          };
        }
        return st;
      }
    };

    const rules = [makeRule({ id: 'rule.temp', allowedRoots: ['%TEMP%'] })];
    const ctrl = new DeepCleanSessionController(undefined, rules, () => ({ TEMP: root }), fsWithHardLinksAndLock);
    const session = await ctrl.runScanToCompletion({ mode: 'deep' });

    expect(session.status).toBe('partial');
    expect(session.inaccessibleCount).toBe(1);
    expect(session.matchedCandidates).toBe(2);
    expect(session.hardLinkDedupedCount).toBe(1);
    expect(session.totalLogicalBytes).toBe(2048);
    expect(session.totalEstimatedReclaimableBytes).toBe(1024);

    const page = ctrl.getPage({ sessionId: session.sessionId, limit: 10 });
    expect(page.items.filter((i) => i.isHardLinkDuplicate)).toHaveLength(1);
  });

  it('suporta caminhos longos (>260 caracteres) sem erro', async () => {
    const root = makeTempDir('coreshift-dc-long-');
    let deepDir = root;
    for (let i = 0; i < 6; i++) {
      deepDir = path.join(deepDir, `segmento_muito_longo_de_teste_0000000000_${i}`);
    }
    const extDir = toExtendedWindowsPath(deepDir);
    fs.mkdirSync(extDir, { recursive: true });
    const longFile = path.join(deepDir, 'arquivo_caminho_longo.tmp');
    expect(longFile.length).toBeGreaterThan(260);
    fs.writeFileSync(toExtendedWindowsPath(longFile), 'conteudo-longo', 'utf8');

    const rules = [makeRule({ id: 'rule.long', allowedRoots: ['%TEMP%'], maxDepth: 12 })];
    const ctrl = new DeepCleanSessionController(undefined, rules, () => ({ TEMP: root }));
    const session = await ctrl.runScanToCompletion({ mode: 'deep' });

    expect(session.status).toBe('completed');
    expect(session.matchedCandidates).toBe(1);
    const page = ctrl.getPage({ sessionId: session.sessionId, limit: 10 });
    expect(page.items[0]?.fileName).toBe('arquivo_caminho_longo.tmp');
  });

  it('suporta cancelamento imediato da varredura deixando status cancelled', async () => {
    const root = makeTempDir('coreshift-dc-cancel-');
    for (let i = 0; i < 120; i++) {
      fs.writeFileSync(path.join(root, `f-${i}.tmp`), 'x', 'utf8');
    }

    const rules = [makeRule({ id: 'rule.many', allowedRoots: ['%TEMP%'] })];
    const ctrl = new DeepCleanSessionController(undefined, rules, () => ({ TEMP: root }));

    const started = ctrl.startScan({ mode: 'deep' });
    ctrl.cancelScan(started.sessionId);

    // Aguarda encerramento assíncrono do loop
    await new Promise((r) => setTimeout(r, 100));
    const finalStatus = ctrl.getStatus(started.sessionId);
    expect(finalStatus?.status).toBe('cancelled');
  });

  it('bloqueia raízes críticas do Windows e gera relatório parcial + exportação sanitizada', async () => {
    expect(isForbiddenRootPath('C:\\Windows\\System32')).toBe(true);
    expect(isForbiddenRootPath('C:\\Windows\\WinSxS')).toBe(true);
    expect(isForbiddenRootPath('C:\\Users\\Joao\\Documents')).toBe(true);
    expect(expandAuthorizedPath('%SystemRoot%\\System32', { SystemRoot: 'C:\\Windows' })).toBeNull();

    const root = makeTempDir('coreshift-dc-partial-');
    fs.writeFileSync(path.join(root, 'ok.tmp'), 'ok', 'utf8');

    const rules = [
      makeRule({ id: 'rule.ok', allowedRoots: ['%TEMP%'] }),
      makeRule({ id: 'rule.blocked', allowedRoots: ['%SystemRoot%\\System32'] })
    ];

    const ctrl = new DeepCleanSessionController(undefined, rules, () => ({
      TEMP: root,
      SystemRoot: 'C:\\Windows',
      USERPROFILE: root
    }));

    const session = await ctrl.runScanToCompletion({ mode: 'deep' });
    expect(session.status).toBe('partial');
    expect(session.warnings.length).toBeGreaterThanOrEqual(1);
    expect(session.matchedCandidates).toBe(1);

    const exported = ctrl.formatSanitizedExport(session.sessionId);
    expect(exported.candidateCount).toBe(1);
    expect(exported.json).toContain('%USERPROFILE%');
    expect(exported.json).not.toContain(root);
  });
});
