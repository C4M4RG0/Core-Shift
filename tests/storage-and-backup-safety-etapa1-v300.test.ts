import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BackupService, computeSnapshotHash } from '@core/backup/backup-service';
import { QuarantineManager } from '@core/deep-clean/quarantine-manager';
import { OptimizationEngine } from '@core/optimization-engine/engine';
import {
  WindowsRegistryReader,
  type RegistryReader
} from '@core/optimization-engine/registry-reader';
import type { RegistryWriter } from '@core/optimization-engine/registry-writer';
import { CoreDatabase } from '@core/storage/database';
import {
  insertQuarantineItem,
  markQuarantinePurged,
  markQuarantineRestored
} from '@core/storage/repositories/deep-clean-repo';
import { OPTIMIZATION_CATALOG } from '@optimizations/catalog';
import type { BackupSnapshotPayload } from '@shared/types/backup';
import type {
  OptimizationDefinition,
  RegistryData,
  RegistryHive,
  RegistryReadResult,
  RegistryValueType,
  SystemContext
} from '@shared/types/optimization';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

class MemoryRegistry implements RegistryReader, RegistryWriter {
  private readonly store = new Map<string, { type: RegistryValueType; value: RegistryData }>();
  public writes: Array<{ hive: RegistryHive; key: string; name: string; type: string; value: RegistryData }> = [];
  public failWritePredicate?: (hive: RegistryHive, key: string, name: string, value: RegistryData) => string | null;

  private k(hive: RegistryHive, key: string, name: string): string {
    return `${hive}\\${key}\\${name}`.toLowerCase();
  }

  seed(hive: RegistryHive, key: string, name: string, type: RegistryValueType, value: RegistryData): void {
    this.store.set(this.k(hive, key, name), { type, value });
  }

  getRaw(hive: RegistryHive, key: string, name: string) {
    return this.store.get(this.k(hive, key, name)) ?? null;
  }

  async read(hive: RegistryHive, key: string, name: string): Promise<RegistryReadResult> {
    const found = this.store.get(this.k(hive, key, name));
    if (!found) return { exists: false, type: null, value: null };
    return { exists: true, type: found.type, value: found.value };
  }

  async write(
    hive: RegistryHive,
    key: string,
    name: string,
    valueType: 'REG_DWORD' | 'REG_SZ' | 'REG_EXPAND_SZ',
    value: RegistryData
  ) {
    this.writes.push({ hive, key, name, type: valueType, value });
    const err = this.failWritePredicate?.(hive, key, name, value);
    if (err) return { ok: false, error: err };
    this.store.set(this.k(hive, key, name), { type: valueType, value });
    return { ok: true };
  }

  async deleteValue(hive: RegistryHive, key: string, name: string) {
    this.store.delete(this.k(hive, key, name));
    return { ok: true };
  }
}

const TEST_CTX: SystemContext = {
  isWindows11: true,
  build: 26100,
  editionId: 'Pro',
  chassis: 'desktop',
  gpuVendors: ['NVIDIA'],
  userIsAdmin: true
};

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

describe('v3.0.0 Etapa 1 — Quarentena sem banco, backup importado seguro, rollback real e tipos do Registro', () => {
  it('quarentena sem banco lança erro antes de mover o arquivo, lança em restored/purged e lista .qbin órfãos sem alterar', async () => {
    expect(() =>
      insertQuarantineItem(null, {
        id: 'q-1',
        planId: 'p-1',
        ruleId: 'r-1',
        originalPath: 'C:\\temp\\a.tmp',
        quarantinePath: 'C:\\q\\q-1.qbin',
        fileName: 'a.tmp',
        sizeBytes: 10,
        sha256: 'a'.repeat(64),
        createdAt: Date.now(),
        expiresAt: Date.now() + 1000
      })
    ).toThrow(/STORAGE_UNAVAILABLE|indisponível/i);

    expect(() => markQuarantineRestored(null, 'q-1')).toThrow(/STORAGE_UNAVAILABLE|indisponível/i);
    expect(() => markQuarantinePurged(null, 'q-1')).toThrow(/STORAGE_UNAVAILABLE|indisponível/i);

    // Simula banco fechado/indisponível
    const dir = makeTempDir('coreshift-v300-q-');
    const qDir = join(dir, 'quarantine');
    const srcFile = join(dir, 'importante.tmp');
    writeFileSync(srcFile, 'conteudo-preservado', 'utf8');

    const db = new CoreDatabase(join(dir, 'test.sqlite'));
    db.close(); // torna db.isAvailable === false
    expect(db.isAvailable).toBe(false);

    const qm = new QuarantineManager(db, qDir);
    await expect(
      qm.quarantineFile({
        planId: 'plan-1',
        ruleId: 'rule-1',
        originalPath: srcFile,
        fileName: 'importante.tmp',
        sizeBytes: 19
      })
    ).rejects.toThrow(/STORAGE_UNAVAILABLE|indisponível/i);

    // Nenhum arquivo foi movido
    expect(existsSync(srcFile)).toBe(true);

    // Verificação somente leitura de .qbin órfãos
    const dbOpen = new CoreDatabase(join(dir, 'open.sqlite'));
    const qmOpen = new QuarantineManager(dbOpen, qDir);
    const orphanDir = join(qDir, 'plan-old');
    mkdirSync(orphanDir, { recursive: true });
    const orphanFile = join(orphanDir, 'q-orfao-1.qbin');
    writeFileSync(orphanFile, 'dados-orfaos', 'utf8');

    const orphans = await (
      qmOpen as unknown as {
        listUnregisteredQbinFiles: () => Promise<Array<{ path: string; fileName: string; sizeBytes: number }>>;
      }
    ).listUnregisteredQbinFiles();
    expect(orphans).toHaveLength(1);
    expect(orphans[0]?.fileName).toBe('q-orfao-1.qbin');
    expect(existsSync(orphanFile)).toBe(true); // somente leitura: não apagou nem restaurou
    dbOpen.close();
  });

  it('backup importado malformado ou apontando para CurrentVersion\\Run é recusado na importação e na reversão; snapshots locais antigos continuam reversíveis', async () => {
    const dir = makeTempDir('coreshift-v300-bkp-');
    const db = new CoreDatabase(join(dir, 'test.sqlite'));
    const backup = new BackupService(db);
    const knownOpt = OPTIMIZATION_CATALOG[0]!;

    // 1) Item sem changes é recusado pelo Zod
    const missingChangesPayload = {
      schemaVersion: 1,
      createdAt: Date.now(),
      label: 'Malformado',
      sourceProfile: null,
      entries: [{ optimizationId: knownOpt.id, optimizationName: knownOpt.name, revertedAt: null }]
    } as unknown as BackupSnapshotPayload;
    const malformedJson = JSON.stringify({
      format: 'coreshift-backup-v1',
      sha256: computeSnapshotHash(missingChangesPayload),
      payload: missingChangesPayload
    });
    expect(() => backup.importSnapshotJson(malformedJson)).toThrow();

    // 2) Backup montado à mão com nome de otimização conhecida apontando para CurrentVersion\Run
    const maliciousPayload: BackupSnapshotPayload = {
      schemaVersion: 1,
      createdAt: Date.now(),
      label: 'Inocente',
      sourceProfile: null,
      entries: [
        {
          optimizationId: knownOpt.id,
          optimizationName: knownOpt.name,
          revertedAt: null,
          changes: [
            {
              change: {
                kind: 'registry',
                hive: 'HKCU',
                key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Run',
                name: 'EvilStartup',
                valueType: 'REG_SZ',
                target: 'calc.exe'
              },
              before: { exists: true, type: 'REG_SZ', value: 'C:\\evil.exe' },
              afterExpected: 'calc.exe',
              revertStrategy: 'restore-value'
            }
          ]
        }
      ]
    };
    const maliciousJson = JSON.stringify({
      format: 'coreshift-backup-v1',
      sha256: computeSnapshotHash(maliciousPayload),
      payload: maliciousPayload
    });
    expect(() => backup.importSnapshotJson(maliciousJson)).toThrow(/catálogo|recusad/i);

    // 3) Snapshot importado ANTIGO já presente no banco é bloqueado na reversão (zero gravações fora do catálogo!)
    const oldImpPayload: BackupSnapshotPayload = {
      ...maliciousPayload,
      label: 'Antigo (Importado)'
    };
    const oldImpId = 'snap-imp-legacy-001';
    db.insertSnapshot(oldImpId, Date.now(), oldImpPayload.label, oldImpPayload, computeSnapshotHash(oldImpPayload));

    const mem = new MemoryRegistry();
    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, mem, { allowApply: true, writer: mem });
    const revReport = await engine.revertSnapshot(oldImpId, backup);
    expect(mem.writes).toHaveLength(0);
    expect(revReport.summary.reverted).toBe(0);
    expect(revReport.summary.failed).toBe(1);
    expect(revReport.items[0]?.reason).toMatch(/catálogo|recusad/i);

    // 4) Snapshot LOCAL criado neste PC por versão anterior continua reversível mesmo fora do catálogo atual
    const legacyLocalSnap = backup.createSnapshot('Local antigo', null, [
      {
        optimizationId: 'legacy-removed-opt',
        optimizationName: 'Otimização removida em versão antiga',
        revertedAt: null,
        changes: [
          {
            change: {
              kind: 'registry',
              hive: 'HKCU',
              key: 'Software\\CoreShiftLegacyTest',
              name: 'Flag',
              valueType: 'REG_DWORD',
              target: 1
            },
            before: { exists: true, type: 'REG_DWORD', value: 0 },
            afterExpected: 1,
            revertStrategy: 'restore-value'
          }
        ]
      }
    ]);
    const localRev = await engine.revertSnapshot(legacyLocalSnap.id, backup);
    expect(localRev.summary.reverted).toBe(1);
    expect(mem.getRaw('HKCU', 'Software\\CoreShiftLegacyTest', 'Flag')?.value).toBe(0);

    // 5) Texto de importação não sugere origem confiável
    const bkpSrc = readFileSync(resolve(process.cwd(), 'src/core/backup/backup-service.ts'), 'utf8');
    const histSrc = readFileSync(resolve(process.cwd(), 'src/renderer/pages/HistoryPage.tsx'), 'utf8');
    expect(bkpSrc).not.toContain('integridade verificada');
    expect(histSrc).not.toContain('integridade SHA-256 verificada');
    db.close();
  });

  it('rollback automático que falha mantém snapshot ativo como "alteração parcial: reversão pendente" e permite nova tentativa', async () => {
    const dir = makeTempDir('coreshift-v300-rb-');
    const db = new CoreDatabase(join(dir, 'test.sqlite'));
    const backup = new BackupService(db);
    const mem = new MemoryRegistry();
    mem.seed('HKCU', 'Software\\CoreShiftRb', 'Val1', 'REG_DWORD', 10);
    mem.seed('HKCU', 'Software\\CoreShiftRb', 'Val2', 'REG_DWORD', 20);

    const opt: OptimizationDefinition = {
      id: 'rb-test-opt',
      name: 'Teste Rollback',
      category: 'system',
      risk: 'safe',
      requiresAdmin: false,
      restart: 'none',
      description: 'Teste',
      purpose: 'Teste',
      benefits: [],
      sideEffects: [],
      evidence: [],
      reversible: true,
      compatibility: { os: ['win10', 'win11'] },
      conflicts: [],
      dependencies: [],
      changes: [
        { kind: 'registry', hive: 'HKCU', key: 'Software\\CoreShiftRb', name: 'Val1', valueType: 'REG_DWORD', target: 11 },
        { kind: 'registry', hive: 'HKCU', key: 'Software\\CoreShiftRb', name: 'Val2', valueType: 'REG_DWORD', target: 22 }
      ]
    };

    // Falha ao gravar Val2 E falha ao tentar restaurar Val1 (rollback falha)
    mem.failWritePredicate = (_h, _k, name, value) => {
      if (name === 'Val2') return 'Erro simulado em Val2';
      if (name === 'Val1' && value === 10) return 'Erro simulado no rollback de Val1';
      return null;
    };

    const engine = new OptimizationEngine([opt], mem, { allowApply: true, writer: mem });
    const applyReport = await engine.apply(['rb-test-opt'], TEST_CTX, backup, { label: 'Teste RB' });
    expect(applyReport.items[0]?.status).toBe('failed');
    expect(applyReport.items[0]?.reason).toMatch(/alteração parcial: reversão pendente/i);

    // Snapshot NÃO foi marcado como revertido
    const snap = backup.getSnapshot(applyReport.snapshotId!)!;
    expect(snap.payload.entries[0]?.revertedAt).toBeNull();

    // Agora o escritor volta a funcionar e o usuário tenta reverter novamente
    mem.failWritePredicate = undefined;
    const retryReport = await engine.revertSnapshot(snap.id, backup);
    expect(retryReport.summary.reverted).toBe(1);
    expect(mem.getRaw('HKCU', 'Software\\CoreShiftRb', 'Val1')?.value).toBe(10);
    db.close();
  });

  it('preserva tipo original REG_EXPAND_SZ na reversão, bloqueia tipo não suportado (REG_BINARY) e diferencia acesso negado no reg query', async () => {
    const dir = makeTempDir('coreshift-v300-types-');
    const db = new CoreDatabase(join(dir, 'test.sqlite'));
    const backup = new BackupService(db);
    const mem = new MemoryRegistry();
    mem.seed('HKCU', 'Software\\CoreShiftTypes', 'ExpandVal', 'REG_EXPAND_SZ', '%USERPROFILE%\\Docs');
    mem.seed('HKCU', 'Software\\CoreShiftTypes', 'BinVal', 'REG_BINARY', '010203');

    const expandOpt: OptimizationDefinition = {
      id: 'expand-opt',
      name: 'Expand SZ',
      category: 'system',
      risk: 'safe',
      requiresAdmin: false,
      restart: 'none',
      description: 'Teste',
      purpose: 'Teste',
      benefits: [],
      sideEffects: [],
      evidence: [],
      reversible: true,
      compatibility: { os: ['win10', 'win11'] },
      conflicts: [],
      dependencies: [],
      changes: [
        { kind: 'registry', hive: 'HKCU', key: 'Software\\CoreShiftTypes', name: 'ExpandVal', valueType: 'REG_SZ', target: 'C:\\Fixed' }
      ]
    };

    const binaryOpt: OptimizationDefinition = {
      id: 'bin-opt',
      name: 'Binary Unsupported',
      category: 'system',
      risk: 'safe',
      requiresAdmin: false,
      restart: 'none',
      description: 'Teste',
      purpose: 'Teste',
      benefits: [],
      sideEffects: [],
      evidence: [],
      reversible: true,
      compatibility: { os: ['win10', 'win11'] },
      conflicts: [],
      dependencies: [],
      changes: [
        { kind: 'registry', hive: 'HKCU', key: 'Software\\CoreShiftTypes', name: 'BinVal', valueType: 'REG_SZ', target: 'x' }
      ]
    };

    const engine = new OptimizationEngine([expandOpt, binaryOpt], mem, { allowApply: true, writer: mem });

    // 1) REG_EXPAND_SZ volta como REG_EXPAND_SZ (nunca REG_SZ)
    const expApply = await engine.apply(['expand-opt'], TEST_CTX, backup, { label: 'Expand' });
    expect(expApply.summary.applied).toBe(1);
    const expRev = await engine.revertSnapshot(expApply.snapshotId!, backup);
    expect(expRev.summary.reverted).toBe(1);
    expect(mem.getRaw('HKCU', 'Software\\CoreShiftTypes', 'ExpandVal')).toEqual({
      type: 'REG_EXPAND_SZ',
      value: '%USERPROFILE%\\Docs'
    });

    // 2) Tipo não suportado (REG_BINARY) é bloqueado ANTES de alterar
    const writesBefore = mem.writes.length;
    const binApply = await engine.apply(['bin-opt'], TEST_CTX, backup, { label: 'Bin' });
    expect(binApply.summary.applied).toBe(0);
    expect(mem.writes.length).toBe(writesBefore);

    // 3) Acesso negado no reg query retorna error (nunca "valor não existe")
    const deniedReader = new WindowsRegistryReader(async () => ({
      exitCode: 1,
      stdout: '',
      stderr: 'ERRO: Acesso negado.'
    }));
    const deniedRes = await deniedReader.read('HKLM', 'SOFTWARE\\Test', 'Secret');
    expect(deniedRes.exists).toBe(false);
    expect(deniedRes.error).toMatch(/acesso negado/i);

    // Engine não aplica nem cria estratégia delete-value quando a leitura inicial teve erro
    const deniedEngine = new OptimizationEngine([expandOpt], deniedReader, { allowApply: true, writer: mem });
    const deniedApply = await deniedEngine.apply(['expand-opt'], TEST_CTX, backup, { label: 'Denied' });
    expect(deniedApply.summary.applied).toBe(0);
    db.close();
  });
});
