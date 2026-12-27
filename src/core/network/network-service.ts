import { isIPv6 } from 'node:net';
import os from 'node:os';
import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { runBinary } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
import type { AppLogger } from '@core/storage/logger';
import type {
  DnsFlushResult,
  NetworkAdapterInfo,
  NetworkInfoReport,
  PingTestResult
} from '@shared/types/v050';

const SAFE_TARGET_RX = /^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/;

interface RawNetworkPayload {
  hostname?: string;
  adapters?: NetworkAdapterInfo[];
}

export class NetworkService {
  constructor(
    private readonly logger?: AppLogger,
    private readonly fetcher: () => Promise<RawNetworkPayload> = () =>
      runScriptJson<RawNetworkPayload>('network-info', {}, 25000)
  ) {}

  async getInfo(): Promise<NetworkInfoReport> {
    let failReason: string | null = null;
    try {
      const raw = await this.fetcher();
      const adapters = Array.isArray(raw.adapters) ? raw.adapters : [];
      if (adapters.length > 0) {
        return {
          collectedAt: Date.now(),
          hostname: raw.hostname || os.hostname(),
          adapters,
          isPartial: false,
          partialReason: null
        };
      }
      failReason = 'A consulta detalhada não retornou adaptadores; exibindo dados parciais (sem gateway e DNS).';
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger?.warn('network', `Coleta detalhada de rede falhou; usando dados parciais: ${msg}`);
      failReason =
        'A coleta detalhada de rede excedeu o tempo limite ou falhou; exibindo dados parciais (sem gateway e DNS).';
    }

    return {
      collectedAt: Date.now(),
      hostname: os.hostname(),
      adapters: buildFallbackAdapters(),
      isPartial: true,
      partialReason: failReason
    };
  }

  async pingTest(target: string, count = 4): Promise<PingTestResult> {
    const cleanTarget = target.trim();
    if (!SAFE_TARGET_RX.test(cleanTarget) || cleanTarget.startsWith('-')) {
      throw new Error('Destino inválido. Informe um IPv4 ou hostname válido (ex.: 1.1.1.1 ou cloudflare.com).');
    }
    const safeCount = Math.min(Math.max(Math.trunc(count), 1), 10);
    const res = await runBinary('ping', ['-n', String(safeCount), '-w', '2000', cleanTarget], {
      timeoutMs: safeCount * 3500 + 5000,
      encoding: 'oem'
    });
    const combined = sanitizeConsoleOutput([res.stdout, res.stderr].filter(Boolean).join('\n'), 4000);
    const parsed = parsePingOutput(combined, cleanTarget, safeCount);
    this.logger?.info(
      'network',
      `Ping ${cleanTarget} (${safeCount}x): avg=${parsed.avgMs ?? 'N/A'}ms, jitter=${parsed.jitterMs ?? 'N/A'}ms, perda=${parsed.lossPct}%`
    );
    return parsed;
  }

  async flushDns(): Promise<DnsFlushResult> {
    const res = await runBinary('ipconfig', ['/flushdns'], { timeoutMs: 10000, encoding: 'oem' });
    const msg = sanitizeConsoleOutput(res.stdout || res.stderr || '', 400);
    const ok = res.exitCode === 0;
    this.logger?.info('network', ok ? 'Cache DNS limpo via ipconfig /flushdns' : `Falha ao limpar DNS: ${msg}`);
    return {
      ok,
      message: msg || (ok ? 'Cache de resolução de DNS liberado com sucesso.' : `Código de saída ${res.exitCode}`),
      executedAt: Date.now()
    };
  }

  formatExportJson(report: NetworkInfoReport, redactSensitive: boolean): string {
    const payload = redactSensitive
      ? {
          ...report,
          hostname: '[OCULTADO]',
          adapters: report.adapters.map((a) => ({
            ...a,
            macAddress: a.macAddress ? '[OCULTADO]' : null,
            ipv4: a.ipv4.map(() => '[OCULTADO]'),
            ipv6: a.ipv6.map(() => '[OCULTADO]'),
            gateways: a.gateways.map(() => '[OCULTADO]')
          }))
        }
      : report;
    return JSON.stringify(payload, null, 2);
  }
}

/**
 * Linha de resposta do ping.exe em qualquer idioma: IPv4 traz `TTL=<n>`; IPv6 não traz TTL, mas
 * mostra o endereço de quem respondeu. O resumo (mínimo/máximo/média) não tem nenhum dos dois.
 */
function isPingReplyLine(line: string): boolean {
  if (/\bTTL=\d+\b/i.test(line)) return true;
  // O `:` depois do endereço é pontuação da frase ("Resposta de ::1:")
  const tokens = line.match(/[0-9a-f:.]*:[0-9a-f:.]+/gi) ?? [];
  return tokens.some((t) => isIPv6(t) || isIPv6(t.replace(/:$/, '')));
}

export function parsePingOutput(output: string, target: string, count: number): PingTestResult {
  const samplesMs: number[] = [];
  // "Destino inacessível" pode ter endereço, mas não tem o tempo "[=<]<n>ms"
  for (const line of output.split(/\r?\n/)) {
    if (!isPingReplyLine(line)) continue;
    const m = line.match(/([=<])\s*(\d+)\s*ms\b/i);
    if (!m) continue;
    const op = m[1];
    const val = Number(m[2]);
    if (Number.isFinite(val)) {
      samplesMs.push(op === '<' ? 0.5 : val);
    }
  }

  const received = Math.min(samplesMs.length, count);
  const lost = Math.max(0, count - received);
  const lossPct = count > 0 ? Math.round((lost / count) * 1000) / 10 : 100;

  let minMs: number | null = null;
  let maxMs: number | null = null;
  let avgMs: number | null = null;
  let jitterMs: number | null = null;

  if (samplesMs.length > 0) {
    minMs = Math.min(...samplesMs);
    maxMs = Math.max(...samplesMs);
    avgMs = round1(samplesMs.reduce((a, b) => a + b, 0) / samplesMs.length);
    if (samplesMs.length >= 2) {
      let diffSum = 0;
      for (let i = 1; i < samplesMs.length; i++) {
        diffSum += Math.abs(samplesMs[i]! - samplesMs[i - 1]!);
      }
      jitterMs = round1(diffSum / (samplesMs.length - 1));
    } else {
      jitterMs = 0;
    }
  }

  return {
    target,
    count,
    sent: count,
    received,
    lost,
    lossPct,
    minMs,
    maxMs,
    avgMs,
    jitterMs,
    samplesMs,
    rawOutput: output,
    testedAt: Date.now()
  };
}

function buildFallbackAdapters(): NetworkAdapterInfo[] {
  const ifaces = os.networkInterfaces();
  const out: NetworkAdapterInfo[] = [];
  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries || entries.length === 0) continue;
    const ipv4 = entries.filter((e) => e.family === 'IPv4' && !e.internal).map((e) => e.address);
    const ipv6 = entries.filter((e) => e.family === 'IPv6' && !e.internal).map((e) => e.address);
    if (ipv4.length === 0 && ipv6.length === 0) continue;
    const mac = entries.find((e) => e.mac && e.mac !== '00:00:00:00:00:00')?.mac ?? null;
    out.push({
      name,
      description: name,
      status: 'Up',
      macAddress: mac,
      linkSpeed: null,
      ipv4,
      ipv6,
      gateways: [],
      dnsServers: [],
      dhcpEnabled: null
    });
  }
  return out;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
