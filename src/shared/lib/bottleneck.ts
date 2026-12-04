import type { BottleneckAnalysis } from '@shared/types/gaming';
import type { MonitorSample } from '@shared/types/system';

/**
 * Análise honesta de possíveis gargalos com base nas amostras reais recentes.
 * Nunca inventa estimativas fictícias de ganho de FPS.
 */
export function analyzeBottleneck(samples: readonly MonitorSample[]): BottleneckAnalysis {
  const recent = samples.slice(-20);
  if (recent.length < 3) {
    return {
      status: 'insufficient-data',
      headline: 'Aguardando amostras suficientes',
      detail: 'Mantenha o monitoramento ativo por alguns segundos para avaliar tendências de CPU, GPU e RAM.',
      avgCpuPct: null,
      avgGpuPct: null,
      avgRamPct: null,
      samplesUsed: recent.length
    };
  }

  const avgCpu = round1(recent.reduce((a, s) => a + s.cpu.usagePct, 0) / recent.length);
  const ramValues = recent.map((s) =>
    s.memory.totalBytes > 0 ? (s.memory.usedBytes / s.memory.totalBytes) * 100 : 0
  );
  const avgRam = round1(ramValues.reduce((a, b) => a + b, 0) / ramValues.length);

  const gpuSamples = recent.map((s) => s.gpu.usagePct).filter((v): v is number => v !== null);
  const avgGpu =
    gpuSamples.length > 0 ? round1(gpuSamples.reduce((a, b) => a + b, 0) / gpuSamples.length) : null;

  if (avgRam >= 90) {
    return {
      status: 'memory-pressure',
      headline: 'Pressão elevada de Memória RAM',
      detail: `Consumo médio de RAM em ${avgRam}%. Uso acima de 90% pode causar paginação em disco e engasgos (stuttering).`,
      avgCpuPct: avgCpu,
      avgGpuPct: avgGpu,
      avgRamPct: avgRam,
      samplesUsed: recent.length
    };
  }

  if (avgCpu >= 85 && (avgGpu === null || avgGpu <= 70)) {
    return {
      status: 'cpu-bound',
      headline: 'Possível limitação por CPU',
      detail: `CPU média em ${avgCpu}% enquanto a GPU está em ${avgGpu !== null ? `${avgGpu}%` : 'indisponível'}. Processos em segundo plano ou carga intensa de CPU podem estar limitando a taxa de quadros.`,
      avgCpuPct: avgCpu,
      avgGpuPct: avgGpu,
      avgRamPct: avgRam,
      samplesUsed: recent.length
    };
  }

  if (avgGpu !== null && avgGpu >= 92 && avgCpu <= 75) {
    return {
      status: 'gpu-bound',
      headline: 'Carga concentrada na GPU (esperado em jogos)',
      detail: `GPU média em ${avgGpu}% com CPU em ${avgCpu}%. Esse é o comportamento normal quando a placa de vídeo está sendo bem aproveitada.`,
      avgCpuPct: avgCpu,
      avgGpuPct: avgGpu,
      avgRamPct: avgRam,
      samplesUsed: recent.length
    };
  }

  return {
    status: 'balanced',
    headline: 'Sem gargalo evidente no momento',
    detail: `Médias recentes — CPU: ${avgCpu}%, GPU: ${avgGpu !== null ? `${avgGpu}%` : 'Não disponível'}, RAM: ${avgRam}%.`,
    avgCpuPct: avgCpu,
    avgGpuPct: avgGpu,
    avgRamPct: avgRam,
    samplesUsed: recent.length
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
