import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BenchmarkService } from '@core/benchmarks/benchmark-service';
import { NetworkService, parsePingOutput } from '@core/network/network-service';
import { CoreDatabase } from '@core/storage/database';
import { parseTrimOutput } from '@core/tools/tools-service';

describe('v0.5.0 — Rede, Ferramentas e Benchmarks', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('faz parse de ping.exe em pt-BR e en-US calculando latência média, jitter e perda', () => {
    const ptOutput = [
      'Disparando 1.1.1.1 com 32 bytes de dados:',
      'Resposta de 1.1.1.1: bytes=32 tempo=10ms TTL=57',
      'Resposta de 1.1.1.1: bytes=32 tempo=14ms TTL=57',
      'Resposta de 1.1.1.1: bytes=32 tempo=12ms TTL=57',
      'Esgotado o tempo limite do pedido.'
    ].join('\n');

    const res = parsePingOutput(ptOutput, '1.1.1.1', 4);
    expect(res.received).toBe(3);
    expect(res.lost).toBe(1);
    expect(res.lossPct).toBe(25);
    expect(res.minMs).toBe(10);
    expect(res.maxMs).toBe(14);
    expect(res.avgMs).toBe(12);
    // |14-10|=4, |12-14|=2 => média 3
    expect(res.jitterMs).toBe(3);

    const enOutput = 'Reply from 8.8.8.8: bytes=32 time<1ms TTL=118\nReply from 8.8.8.8: bytes=32 time=2ms TTL=118';
    const resEn = parsePingOutput(enOutput, '8.8.8.8', 2);
    expect(resEn.received).toBe(2);
    expect(resEn.lossPct).toBe(0);
    expect(resEn.minMs).toBe(0.5);
  });

  it('rejeita destinos de ping inválidos e oculta dados sensíveis ao exportar rede', async () => {
    const net = new NetworkService(undefined, async () => ({
      hostname: 'PC-SECRETO',
      adapters: [
        {
          name: 'Ethernet',
          description: 'Realtek',
          status: 'Up',
          macAddress: 'AA-BB-CC-DD-EE-FF',
          linkSpeed: '1 Gbps',
          ipv4: ['192.168.1.50'],
          ipv6: ['fe80::1'],
          gateways: ['192.168.1.1'],
          dnsServers: ['1.1.1.1'],
          dhcpEnabled: true
        }
      ]
    }));

    await expect(net.pingTest('1.1.1.1 & calc.exe', 4)).rejects.toThrow(/Destino inválido/i);

    const report = await net.getInfo();
    const redacted = net.formatExportJson(report, true);
    expect(redacted).not.toContain('PC-SECRETO');
    expect(redacted).not.toContain('AA-BB-CC-DD-EE-FF');
    expect(redacted).not.toContain('192.168.1.50');
    expect(redacted).toContain('[OCULTADO]');
  });

  it('interpreta corretamente a saída de fsutil DisableDeleteNotify (TRIM)', () => {
    const parsed = parseTrimOutput('NTFS DisableDeleteNotify = 0  (Disabled)\nReFS DisableDeleteNotify = 1  (Enabled)');
    expect(parsed.ntfsTrimEnabled).toBe(true);
    expect(parsed.refsTrimEnabled).toBe(false);
  });

  it('executa benchmark controlado (CPU, RAM e Disco) e persiste no SQLite v6', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coreshift-bench-test-'));
    tempDirs.push(dir);
    const db = new CoreDatabase(path.join(dir, 'bench.sqlite'));
    const svc = new BenchmarkService(db);

    const run = await svc.runBenchmark('all', 'Teste v0.5.0', {
      cpuTargetMs: 120,
      memoryBufferMB: 8,
      storageFileMB: 4
    });

    expect(run.cpu?.singleThreadOpsPerSec).toBeGreaterThan(0);
    expect(run.cpu?.multiThreadOpsPerSec).toBeGreaterThan(0);
    expect(run.memory?.copyMBps).toBeGreaterThan(0);
    expect(run.storage?.seqWriteMBps).toBeGreaterThan(0);
    expect(run.storage?.seqReadMBps).toBeGreaterThan(0);

    const list = svc.listRuns();
    expect(list).toHaveLength(1);
    expect(list[0]?.label).toBe('Teste v0.5.0');

    expect(svc.deleteRun(run.id)).toBe(true);
    expect(svc.listRuns()).toHaveLength(0);
    db.close();
  });

  it('garante que network-info.ps1 é estritamente somente leitura', () => {
    const scriptPath = path.resolve(process.cwd(), 'scripts/powershell/network-info.ps1');
    const content = fs.readFileSync(scriptPath, 'utf8');
    expect(content).not.toMatch(/Set-Net|Remove-Net|New-Net|Disable-Net|Enable-Net/i);
  });
});
