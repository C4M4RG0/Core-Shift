import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { Worker } from 'node:worker_threads';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type {
  BenchmarkKind,
  BenchmarkRunRecord,
  CpuBenchmarkMetrics,
  MemoryBenchmarkMetrics,
  StorageBenchmarkMetrics
} from '@shared/types/v050';

const CPU_WORKER_CODE = `
const { parentPort, workerData } = require('node:worker_threads');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');

const targetMs = workerData.targetMs;
const end = performance.now() + targetMs;
let ops = 0;
let buf = Buffer.from('coreshift-benchmark-seed-v050');
while (performance.now() < end) {
  buf = crypto.createHash('sha256').update(buf).digest();
  ops++;
}
parentPort.postMessage(ops);
`;

export interface BenchmarkOptions {
  cpuTargetMs?: number;
  memoryBufferMB?: number;
  storageFileMB?: number;
}

export class BenchmarkService {
  constructor(
    private readonly db: CoreDatabase,
    private readonly logger?: AppLogger
  ) {}

  listRuns(limit = 50): BenchmarkRunRecord[] {
    return this.db.listBenchmarkRuns(limit);
  }

  deleteRun(id: string): boolean {
    return this.db.deleteBenchmarkRun(id);
  }

  async runBenchmark(
    kind: BenchmarkKind,
    label?: string,
    options: BenchmarkOptions = {}
  ): Promise<BenchmarkRunRecord> {
    const started = performance.now();
    const cpuModel = os.cpus()[0]?.model?.trim() ?? null;

    let cpu: CpuBenchmarkMetrics | null = null;
    let memory: MemoryBenchmarkMetrics | null = null;
    let storage: StorageBenchmarkMetrics | null = null;

    if (kind === 'cpu' || kind === 'all') {
      cpu = await runCpuBenchmark(options.cpuTargetMs ?? 600);
    }
    if (kind === 'memory' || kind === 'all') {
      memory = runMemoryBenchmark(options.memoryBufferMB ?? 64);
    }
    if (kind === 'storage' || kind === 'all') {
      storage = runStorageBenchmark(options.storageFileMB ?? 32);
    }

    const totalDurationMs = Math.max(1, Math.round(performance.now() - started));
    const cleanLabel =
      label?.trim() ||
      `Benchmark ${kind === 'all' ? 'Completo' : kind.toUpperCase()} (${new Date().toLocaleTimeString('pt-BR')})`;

    const record: BenchmarkRunRecord = {
      id: `bench-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      createdAt: Date.now(),
      kind,
      label: cleanLabel,
      cpuModel,
      cpu,
      memory,
      storage,
      totalDurationMs
    };

    this.db.insertBenchmarkRun(record);
    this.logger?.info('benchmarks', `Benchmark (${kind}) concluído em ${totalDurationMs}ms`);
    return record;
  }
}

export async function runCpuBenchmark(targetMs = 600): Promise<CpuBenchmarkMetrics> {
  const safeTarget = Math.min(Math.max(targetMs, 100), 3000);

  // 1. Single-thread
  const stStart = performance.now();
  const stEnd = stStart + safeTarget;
  let stOps = 0;
  let buf = Buffer.from('coreshift-benchmark-seed-v050');
  while (performance.now() < stEnd) {
    buf = crypto.createHash('sha256').update(buf).digest();
    stOps++;
  }
  const singleThreadMs = Math.max(1, Math.round(performance.now() - stStart));
  const singleThreadOpsPerSec = Math.round((stOps / singleThreadMs) * 1000);

  // 2. Multi-thread via worker_threads (até 16 threads para manter resposta estável)
  const threadsUsed = Math.min(Math.max(os.cpus().length, 1), 16);
  const mtStart = performance.now();
  let mtOps = 0;
  try {
    const counts = await Promise.all(
      Array.from({ length: threadsUsed }, () => runCpuWorker(safeTarget))
    );
    mtOps = counts.reduce((a, b) => a + b, 0);
  } catch {
    // Fallback seguro caso worker_threads não esteja disponível
    mtOps = stOps;
  }
  const multiThreadMs = Math.max(1, Math.round(performance.now() - mtStart));
  const multiThreadOpsPerSec = Math.round((mtOps / multiThreadMs) * 1000);

  return {
    singleThreadOpsPerSec,
    singleThreadMs,
    multiThreadOpsPerSec,
    multiThreadMs,
    threadsUsed
  };
}

function runCpuWorker(targetMs: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(CPU_WORKER_CODE, { eval: true, workerData: { targetMs } });
    worker.once('message', (ops: number) => {
      void worker.terminate();
      resolve(Number(ops) || 0);
    });
    worker.once('error', reject);
  });
}

export function runMemoryBenchmark(bufferSizeMB = 64): MemoryBenchmarkMetrics {
  const safeMB = Math.min(Math.max(Math.trunc(bufferSizeMB), 8), 128);
  const bytes = safeMB * 1024 * 1024;
  const src = new Uint8Array(bytes);
  const dst = new Uint8Array(bytes);
  const t0 = performance.now();

  // Escrita sequencial
  const w0 = performance.now();
  for (let i = 0; i < bytes; i += 64) {
    src[i] = i & 0xff;
  }
  const wMs = Math.max(0.5, performance.now() - w0);

  // Cópia de buffer (bandwidth)
  const c0 = performance.now();
  dst.set(src);
  const cMs = Math.max(0.5, performance.now() - c0);

  // Leitura sequencial
  const r0 = performance.now();
  let checksum = 0;
  for (let i = 0; i < bytes; i += 64) {
    checksum = (checksum + dst[i]!) & 0xffff;
  }
  const rMs = Math.max(0.5, performance.now() - r0);
  // Evita eliminação morta pelo JIT
  if (checksum < 0) throw new Error('unreachable');

  const durationMs = Math.max(1, Math.round(performance.now() - t0));
  return {
    bufferSizeMB: safeMB,
    writeMBps: round1(safeMB / (wMs / 1000)),
    copyMBps: round1(safeMB / (cMs / 1000)),
    readMBps: round1(safeMB / (rMs / 1000)),
    durationMs
  };
}

export function runStorageBenchmark(fileSizeMB = 32): StorageBenchmarkMetrics {
  const safeMB = Math.min(Math.max(Math.trunc(fileSizeMB), 4), 128);
  const dir = os.tmpdir();
  const tempFile = path.join(dir, `coreshift-bench-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.tmp`);
  const chunk = crypto.randomBytes(1024 * 1024); // 1 MB
  const readBuf = Buffer.allocUnsafe(1024 * 1024);
  const t0 = performance.now();

  try {
    // Escrita sequencial com fsync
    const w0 = performance.now();
    const wfd = fs.openSync(tempFile, 'w');
    try {
      for (let i = 0; i < safeMB; i++) {
        fs.writeSync(wfd, chunk, 0, chunk.length);
      }
      fs.fsyncSync(wfd);
    } finally {
      fs.closeSync(wfd);
    }
    const wMs = Math.max(1, performance.now() - w0);

    // Leitura sequencial
    const r0 = performance.now();
    const rfd = fs.openSync(tempFile, 'r');
    try {
      let bytesRead = 0;
      do {
        bytesRead = fs.readSync(rfd, readBuf, 0, readBuf.length, null);
      } while (bytesRead > 0);
    } finally {
      fs.closeSync(rfd);
    }
    const rMs = Math.max(1, performance.now() - r0);

    return {
      fileSizeMB: safeMB,
      seqWriteMBps: round1(safeMB / (wMs / 1000)),
      seqReadMBps: round1(safeMB / (rMs / 1000)),
      durationMs: Math.max(1, Math.round(performance.now() - t0)),
      directory: dir
    };
  } finally {
    try {
      fs.rmSync(tempFile, { force: true });
    } catch {
      // ignore
    }
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
