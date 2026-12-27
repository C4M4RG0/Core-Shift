import type { BenchmarkRunRecord, CpuBenchmarkMetrics } from '@shared/types/v050';
import { formatPercent } from './format';

type Cpu = CpuBenchmarkMetrics | null | undefined;

const num = (n: number) => n.toLocaleString('pt-BR');

export function deltaPct(base: number | null | undefined, next: number | null | undefined): string {
  if (!base || !next || base <= 0) return '—';
  const pct = ((next - base) / base) * 100;
  return `${pct > 0 ? '+' : ''}${formatPercent(pct, 1)}`;
}

/**
 * Resultado multi-thread, ou `null` quando não houve medição. Até a 3.0.3, uma falha dos processos
 * paralelos gravava um valor inventado, reconhecível pela duração menor que o mínimo do teste (100 ms).
 */
export function multiThreadOps(cpu: Cpu): number | null {
  if (!cpu || cpu.multiThreadOpsPerSec === null) return null;
  if (cpu.multiThreadMethod === undefined && (cpu.multiThreadMs ?? 0) < 100) return null;
  return cpu.multiThreadOpsPerSec;
}

/** Só compara resultados medidos da mesma forma. */
export function multiThreadDelta(before: Cpu, after: Cpu): { text: string; note: string | null } {
  const [base, next] = [multiThreadOps(before), multiThreadOps(after)];
  if (base !== null && next !== null && before!.multiThreadMethod !== after!.multiThreadMethod) {
    return { text: '—', note: 'Medidos de formas diferentes; repita o teste para comparar.' };
  }
  return { text: deltaPct(base, next), note: null };
}

/** Resumo de uma execução para o histórico. */
export function describeRun(run: Pick<BenchmarkRunRecord, 'cpu' | 'memory' | 'storage'>): string {
  const parts: string[] = [];
  if (run.cpu) {
    const mt = multiThreadOps(run.cpu);
    parts.push(
      `CPU: um núcleo ${num(run.cpu.singleThreadOpsPerSec)} ops/s, multi-thread ${mt === null ? 'não disponível' : `${num(mt)} ops/s`}`
    );
  }
  if (run.memory) parts.push(`RAM: cópia ${num(run.memory.copyMBps)} MB/s`);
  if (run.storage) {
    parts.push(
      `Disco: escrita ${num(run.storage.seqWriteMBps)} MB/s, leitura com cache do Windows ${num(run.storage.seqReadMBps)} MB/s`
    );
  }
  return parts.join(' • ');
}
