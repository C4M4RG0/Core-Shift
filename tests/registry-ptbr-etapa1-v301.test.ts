import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BackupService } from '@core/backup/backup-service';
import { GamingService } from '@core/gaming/gaming-service';
import { OptimizationEngine } from '@core/optimization-engine/engine';
import {
  WindowsRegistryReader,
  type RegistryQueryRunner
} from '@core/optimization-engine/registry-reader';
import { WindowsRegistryWriter } from '@core/optimization-engine/registry-writer';
import { CoreDatabase } from '@core/storage/database';
import { OPTIMIZATION_CATALOG } from '@optimizations/catalog';
import type { RegistryData, RegistryValueType, SystemContext } from '@shared/types/optimization';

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

const PT_BR_NOT_FOUND = 'ERRO: O sistema não pôde localizar a chave do Registro ou valor especificado.';
const EN_US_NOT_FOUND = 'ERROR: The system was unable to find the specified registry key or value.';
const PT_BR_ACCESS_DENIED = 'ERRO: Acesso negado.';
const EN_US_ACCESS_DENIED = 'ERROR: Access is denied.';
const DE_DE_NOT_FOUND = 'FEHLER: Der angegebene Registrierungsschlüssel bzw. Wert wurde nicht gefunden.';

function makeFakeSystemContext(): SystemContext {
  return {
    build: 26100,
    isWindows11: true,
    editionId: 'Professional',
    chassis: 'desktop',
    gpuVendors: ['NVIDIA'],
    userIsAdmin: true
  };
}

/**
 * Simulador fiel do `reg.exe` (query/add/delete) em memória com resposta configurável por idioma.
 */
function createFakeRegRunner(notFoundMsg: string) {
  const store = new Map<string, { type: RegistryValueType; value: RegistryData }>();
  const keyOf = (fullPath: string, valueName: string) => `${fullPath.toLowerCase()}::${valueName.toLowerCase()}`;

  const runner: RegistryQueryRunner = async (_bin, args) => {
    const cmd = args[0];
    const fullPath = args[1] ?? '';
    const isDefault = args.includes('/ve');
    const vIdx = args.indexOf('/v');
    const valueName = isDefault ? '' : vIdx >= 0 ? (args[vIdx + 1] ?? '') : '';

    if (cmd === 'query') {
      if (!isDefault && vIdx < 0) {
        // Consulta de chave inteira (usada em deleteKey)
        const prefix = `${fullPath.toLowerCase()}::`;
        const hasAny = Array.from(store.keys()).some((k) => k.startsWith(prefix));
        if (!hasAny) {
          return { exitCode: 1, stdout: '', stderr: notFoundMsg, durationMs: 1 };
        }
        return { exitCode: 0, stdout: `${fullPath}\r\n`, stderr: '', durationMs: 1 };
      }

      const entry = store.get(keyOf(fullPath, valueName));
      if (!entry) {
        return { exitCode: 1, stdout: '', stderr: notFoundMsg, durationMs: 1 };
      }
      const label = isDefault ? '(Padrão)' : valueName;
      const formattedVal =
        entry.type === 'REG_DWORD' ? `0x${Number(entry.value).toString(16)}` : String(entry.value);
      return {
        exitCode: 0,
        stdout: `\r\n${fullPath}\r\n    ${label}    ${entry.type}    ${formattedVal}\r\n`,
        stderr: '',
        durationMs: 1
      };
    }

    if (cmd === 'add') {
      const tIdx = args.indexOf('/t');
      const dIdx = args.indexOf('/d');
      const type = (args[tIdx + 1] ?? 'REG_SZ') as RegistryValueType;
      const rawData = args[dIdx + 1] ?? '';
      const val: RegistryData = type === 'REG_DWORD' ? Number(rawData) : rawData;
      store.set(keyOf(fullPath, valueName), { type, value: val });
      return { exitCode: 0, stdout: 'A operação foi concluída com êxito.', stderr: '', durationMs: 1 };
    }

    if (cmd === 'delete') {
      if (!isDefault && vIdx < 0) {
        const prefix = `${fullPath.toLowerCase()}::`;
        for (const k of Array.from(store.keys())) {
          if (k.startsWith(prefix)) store.delete(k);
        }
        return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
      }
      store.delete(keyOf(fullPath, valueName));
      return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
    }

    return { exitCode: 1, stdout: '', stderr: 'unsupported', durationMs: 1 };
  };

  return { runner, store };
}

describe('v3.0.1 Etapa 1 — Otimizações e restauração no Windows em português', () => {
  it('catálogo inteiro com Registro falso vazio: aplicar, conferir e reverter dão o mesmo resultado em PT-BR e EN-US', async () => {
    const dir = makeTempDir('coreshift-v301-e1-cat-');
    const allIds = OPTIMIZATION_CATALOG.map((o) => o.id);
    const sys = makeFakeSystemContext();

    const runInLocale = async (localeTag: string, notFoundMsg: string) => {
      const db = new CoreDatabase(join(dir, `${localeTag}.sqlite`));
      const backup = new BackupService(db);
      const { runner } = createFakeRegRunner(notFoundMsg);
      const reader = new WindowsRegistryReader(runner);
      const writer = new WindowsRegistryWriter(runner);
      const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reader, { allowApply: true, writer });

      const applyRes = await engine.apply(allIds, sys, backup, { sourceProfile: 'custom' });
      const appliedCount = applyRes.summary.applied;
      expect(applyRes.snapshotId).toBeTruthy();

      const revertRes = await engine.revertSnapshot(applyRes.snapshotId!, backup);
      const compareAfter = await backup.compareWithCurrent(applyRes.snapshotId!, reader);
      db.close();

      return {
        appliedCount,
        revertedCount: revertRes.summary.reverted,
        failedRevertCount: revertRes.summary.failed,
        readErrorItems: compareAfter.items.filter((i) => i.status === 'read-error').length
      };
    };

    const en = await runInLocale('en', EN_US_NOT_FOUND);
    const pt = await runInLocale('pt', PT_BR_NOT_FOUND);

    expect(en.appliedCount).toBeGreaterThanOrEqual(20);
    expect(pt.appliedCount).toBe(en.appliedCount);
    expect(pt.revertedCount).toBe(en.revertedCount);
    expect(pt.failedRevertCount).toBe(0);
    expect(pt.readErrorItems).toBe(0);
  });

  it('reconhece mensagem PT-BR com acento corrompido (OEM) e mantém bloqueio para Acesso Negado em PT-BR e EN-US', async () => {
    const corruptedPtBr = 'ERRO: O sistema nÆo p\u201cde localizar a chave do Registro ou valor especificado.';
    const readerCorrupted = new WindowsRegistryReader(async () => ({
      exitCode: 1,
      stdout: '',
      stderr: corruptedPtBr,
      durationMs: 1
    }));
    const rCorrupted = await readerCorrupted.read('HKCU', 'Software\\CoreShiftTest', 'Val');
    expect(rCorrupted.exists).toBe(false);
    expect(rCorrupted.error).toBeUndefined();

    for (const deniedStderr of [PT_BR_ACCESS_DENIED, EN_US_ACCESS_DENIED]) {
      const readerDenied = new WindowsRegistryReader(async () => ({
        exitCode: 1,
        stdout: '',
        stderr: deniedStderr,
        durationMs: 1
      }));
      const rDenied = await readerDenied.read('HKLM', 'SYSTEM\\CurrentControlSet\\Control', 'Val');
      expect(rDenied.exists).toBe(false);
      expect(rDenied.error).toMatch(/Acesso negado/i);
    }
  });

  it('idioma desconhecido (ex.: alemão) usa consulta somente leitura independente do idioma para separar ausente, acesso negado e dúvida', async () => {
    // 1. Consulta independente confirma 'not-found' -> trata como ausente sem erro
    const readerNotFound = new WindowsRegistryReader(
      async () => ({ exitCode: 1, stdout: '', stderr: DE_DE_NOT_FOUND, durationMs: 1 }),
      async () => ({ status: 'not-found' })
    );
    const r1 = await readerNotFound.read('HKCU', 'Software\\CoreShiftTest', 'Val');
    expect(r1.exists).toBe(false);
    expect(r1.error).toBeUndefined();

    // 2. Consulta independente confirma 'access-denied' -> bloqueia com erro claro
    const readerDenied = new WindowsRegistryReader(
      async () => ({ exitCode: 1, stdout: '', stderr: 'FEHLER: Zugriff verweigert.', durationMs: 1 }),
      async () => ({ status: 'access-denied' })
    );
    const r2 = await readerDenied.read('HKLM', 'SYSTEM\\Protected', 'Val');
    expect(r2.exists).toBe(false);
    expect(r2.error).toMatch(/Acesso negado/i);

    // 3. Consulta independente inconclusiva ('unknown') -> mantém bloqueio com mensagem clara
    const readerUnknown = new WindowsRegistryReader(
      async () => ({ exitCode: 1, stdout: '', stderr: 'FEHLER: Unbekannter Fehler.', durationMs: 1 }),
      async () => ({ status: 'unknown', detail: 'probe unavailable' })
    );
    const r3 = await readerUnknown.read('HKCU', 'Software\\CoreShiftTest', 'Val');
    expect(r3.exists).toBe(false);
    expect(r3.error).toBeTruthy();
  });

  it('nova tentativa de reversão de item que falhou na 3.0.0 (valor já removido) conclui como revertido em PT-BR e GamingService funciona sem falso erro', async () => {
    const dir = makeTempDir('coreshift-v301-e1-retry-');
    const db = new CoreDatabase(join(dir, 'retry.sqlite'));
    const backup = new BackupService(db);
    const { runner, store } = createFakeRegRunner(PT_BR_NOT_FOUND);
    const reader = new WindowsRegistryReader(runner);
    const writer = new WindowsRegistryWriter(runner);
    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reader, { allowApply: true, writer });
    const sys = makeFakeSystemContext();

    // Pega uma otimização simples de HKCU cujo valor não existia antes
    const opt = OPTIMIZATION_CATALOG.find(
      (o) => !o.requiresAdmin && o.changes.length === 1 && o.changes[0]!.hive === 'HKCU'
    )!;
    const applyRes = await engine.apply([opt.id], sys, backup);
    expect(applyRes.summary.applied).toBe(1);

    // Simula estado deixado pela 3.0.0: valor já foi removido do Registro, mas snapshot ficou com revertedAt = null
    store.clear();

    const retryRevert = await engine.revertSnapshot(applyRes.snapshotId!, backup);
    expect(retryRevert.summary.reverted).toBe(1);
    expect(retryRevert.summary.failed).toBe(0);

    const compare = await backup.compareWithCurrent(applyRes.snapshotId!, reader);
    expect(compare.items.every((i) => i.status === 'reverted-matches-original')).toBe(true);

    // GamingService com reg.exe em PT-BR (chaves ausentes inicialmente)
    const gaming = new GamingService(db, reader, writer, undefined, async () => ({
      games: [],
      gpuPrefs: {},
      powerPlans: []
    }));
    const saved = await gaming.saveGameProfile({
      gameId: 'ptbr-game',
      gameName: 'Jogo PT-BR',
      platform: 'steam',
      executablePath: 'C:\\Jogos\\teste.exe',
      gpuPreference: 'high-performance'
    });
    expect(saved.gpuPreference).toBe('high-performance');
    const deleted = await gaming.deleteGameProfile('ptbr-game', true);
    expect(deleted.deleted).toBe(true);
    expect(deleted.gpuRestored).toBe(true);

    db.close();
  });
});
