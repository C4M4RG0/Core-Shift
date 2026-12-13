import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BenchmarkService,
  runMemoryBenchmark,
  runStorageBenchmark
} from '@core/benchmarks/benchmark-service';
import { CoreDatabase } from '@core/storage/database';
import {
  benchmarksDeleteArgsSchema,
  benchmarksRunArgsSchema
} from '@shared/schemas/ipc';

const cleanupPaths: string[] = [];

function makeTempDb(): CoreDatabase {
  const dir = mkdtempSync(join(tmpdir(), 'coreshift-bench-e4-'));
  cleanupPaths.push(dir);
  return new CoreDatabase(join(dir, 'bench.sqlite'));
}

afterEach(() => {
  while (cleanupPaths.length > 0) {
    const p = cleanupPaths.pop()!;
    try {
      rmSync(p, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('Etapa 4 — Benchmarks (execução parcial, limites, persistência e validação IPC)', () => {
  it('executa benchmarks individuais (memory e storage), aplica limites seguros e gerencia histórico no SQLite', async () => {
    const db = makeTempDb();
    try {
      const svc = new BenchmarkService(db);

      const memRun = await svc.runBenchmark('memory', '  Teste RAM  ', { memoryBufferMB: 1 });
      expect(memRun.kind).toBe('memory');
      expect(memRun.label).toBe('Teste RAM');
      expect(memRun.cpu).toBeNull();
      expect(memRun.storage).toBeNull();
      // memoryBufferMB é limitado no mínimo em 8 MB
      expect(memRun.memory?.bufferSizeMB).toBe(8);
      expect(memRun.memory?.writeMBps).toBeGreaterThan(0);

      const diskRun = await svc.runBenchmark('storage', '', { storageFileMB: 1 });
      expect(diskRun.kind).toBe('storage');
      expect(diskRun.label).toContain('Benchmark STORAGE');
      // storageFileMB é limitado no mínimo em 4 MB
      expect(diskRun.storage?.fileSizeMB).toBe(4);
      expect(diskRun.storage?.seqWriteMBps).toBeGreaterThan(0);
      expect(diskRun.storage?.seqReadMBps).toBeGreaterThan(0);

      const listed = svc.listRuns(10);
      expect(listed).toHaveLength(2);
      expect(svc.deleteRun(memRun.id)).toBe(true);
      expect(svc.deleteRun('bench-inexistente')).toBe(false);
      expect(svc.listRuns(10)).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('aplica clamp superior/inferior nos helpers diretos de memória e armazenamento', () => {
    const mem = runMemoryBenchmark(2);
    expect(mem.bufferSizeMB).toBe(8);
    expect(mem.copyMBps).toBeGreaterThan(0);
    expect(mem.readMBps).toBeGreaterThan(0);

    const storage = runStorageBenchmark(2);
    expect(storage.fileSizeMB).toBe(4);
    expect(storage.durationMs).toBeGreaterThanOrEqual(1);
  });

  it('valida argumentos IPC de benchmarks (sucesso, tipo inválido, rótulo longo, ID curto e campo extra)', () => {
    expect(benchmarksRunArgsSchema.safeParse({ kind: 'cpu', label: 'Antes do ajuste' }).success).toBe(true);
    expect(benchmarksRunArgsSchema.safeParse({ kind: 'all' }).success).toBe(true);
    expect(benchmarksRunArgsSchema.safeParse({ kind: 'gpu' }).success).toBe(false);
    expect(benchmarksRunArgsSchema.safeParse({ kind: 'cpu', label: 'x'.repeat(121) }).success).toBe(false);
    expect(benchmarksRunArgsSchema.safeParse({ kind: 'cpu', extra: true }).success).toBe(false);

    expect(benchmarksDeleteArgsSchema.safeParse({ id: 'bench-1234' }).success).toBe(true);
    expect(benchmarksDeleteArgsSchema.safeParse({ id: 'abc' }).success).toBe(false);
    expect(benchmarksDeleteArgsSchema.safeParse({ id: 'bench-1234', extra: 1 }).success).toBe(false);
  });
});
