import { afterEach, describe, expect, it, vi } from 'vitest';

const runBinaryMock = vi.hoisted(() => vi.fn());

vi.mock('@core/security/exec', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@core/security/exec')>();
  return {
    ...actual,
    runBinary: runBinaryMock
  };
});

import { NetworkService, parsePingOutput } from '@core/network/network-service';
import { ExecError } from '@core/security/exec';
import {
  networkExportArgsSchema,
  networkPingArgsSchema
} from '@shared/schemas/ipc';

afterEach(() => {
  runBinaryMock.mockReset();
});

describe('Etapa 4 — Network (parse PowerShell, ping/DNS, erros/timeouts e validação IPC)', () => {
  it('interpreta saída JSON sanitizada do PowerShell network-info e faz fallback em JSON malformado, vazio ou timeout', async () => {
    const svc = new NetworkService();

    // 1. Saída JSON sanitizada válida
    runBinaryMock.mockResolvedValueOnce({
      exitCode: 0,
      stdout: JSON.stringify({
        hostname: 'WORKSTATION-TEST',
        adapters: [
          {
            name: 'Ethernet',
            description: 'Intel I225-V',
            status: 'Up',
            macAddress: 'AA-BB-CC-DD-EE-FF',
            linkSpeed: '1 Gbps',
            ipv4: ['192.168.1.50'],
            ipv6: [],
            gateways: ['192.168.1.1'],
            dnsServers: ['1.1.1.1'],
            dhcpEnabled: true
          }
        ]
      }),
      stderr: ''
    });

    const okReport = await svc.getInfo();
    expect(okReport.hostname).toBe('WORKSTATION-TEST');
    expect(okReport.adapters).toHaveLength(1);
    expect(okReport.adapters[0]?.dnsServers).toEqual(['1.1.1.1']);

    // 2. JSON malformado -> fallback para os.networkInterfaces() sem lançar
    runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: '{adapters: invalid', stderr: '' });
    const malformedFallback = await svc.getInfo();
    expect(malformedFallback.hostname.length).toBeGreaterThan(0);
    expect(Array.isArray(malformedFallback.adapters)).toBe(true);

    // 3. Saída vazia -> fallback
    runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' });
    const emptyFallback = await svc.getInfo();
    expect(Array.isArray(emptyFallback.adapters)).toBe(true);

    // 4. Timeout -> fallback
    runBinaryMock.mockRejectedValueOnce(new ExecError('TIMEOUT', 'Timeout network-info'));
    const timeoutFallback = await svc.getInfo();
    expect(Array.isArray(timeoutFallback.adapters)).toBe(true);
  });

  it('interpreta saídas de ping (en-US, pt-BR, 100% perda, amostra única) e executa pingTest/flushDns com mocks', async () => {
    const enOut = [
      'Reply from 8.8.8.8: bytes=32 time<1ms TTL=117',
      'Reply from 8.8.8.8: bytes=32 time=11ms TTL=117'
    ].join('\n');
    const enParsed = parsePingOutput(enOut, '8.8.8.8', 2);
    expect(enParsed.received).toBe(2);
    expect(enParsed.lossPct).toBe(0);
    expect(enParsed.minMs).toBe(0.5);
    expect(enParsed.maxMs).toBe(11);
    expect(enParsed.jitterMs).toBe(10.5);

    const singleParsed = parsePingOutput('Resposta de 1.1.1.1: bytes=32 tempo=14ms TTL=56', '1.1.1.1', 1);
    expect(singleParsed.jitterMs).toBe(0);

    const lostParsed = parsePingOutput('Esgotado o tempo limite do pedido.', '192.0.2.1', 4);
    expect(lostParsed.received).toBe(0);
    expect(lostParsed.lossPct).toBe(100);
    expect(lostParsed.avgMs).toBeNull();

    const svc = new NetworkService();
    await expect(svc.pingTest('1.1.1.1 & whoami')).rejects.toThrow(/Destino inválido/);
    await expect(svc.pingTest('-t')).rejects.toThrow(/Destino inválido/);

    runBinaryMock.mockResolvedValueOnce({
      exitCode: 0,
      stdout: 'Resposta de 1.1.1.1: bytes=32 tempo=9ms TTL=56\nResposta de 1.1.1.1: bytes=32 tempo=11ms TTL=56',
      stderr: ''
    });
    const pingRes = await svc.pingTest('1.1.1.1', 2);
    expect(pingRes.avgMs).toBe(10);

    runBinaryMock.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: 'Acesso negado.' });
    const dnsFail = await svc.flushDns();
    expect(dnsFail.ok).toBe(false);
    expect(dnsFail.message).toContain('Acesso negado');

    runBinaryMock.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' });
    const dnsOk = await svc.flushDns();
    expect(dnsOk.ok).toBe(true);
    expect(dnsOk.message).toContain('DNS');
  });

  it('valida argumentos IPC de Rede e ocultação de dados sensíveis na exportação', () => {
    expect(networkPingArgsSchema.safeParse({ target: '1.1.1.1', count: 4 }).success).toBe(true);
    expect(networkPingArgsSchema.safeParse({ target: 'cloudflare.com' }).success).toBe(true);
    expect(networkPingArgsSchema.safeParse({ target: '1.1.1.1; calc', count: 4 }).success).toBe(false);
    expect(networkPingArgsSchema.safeParse({ target: '1.1.1.1', count: 11 }).success).toBe(false);
    expect(networkPingArgsSchema.safeParse({ target: '1.1.1.1', count: 0 }).success).toBe(false);

    expect(networkExportArgsSchema.safeParse({ redactSensitive: true }).success).toBe(true);
    expect(networkExportArgsSchema.safeParse(undefined).success).toBe(true);
    expect(networkExportArgsSchema.safeParse({ redactSensitive: 'yes' }).success).toBe(false);

    const svc = new NetworkService();
    const json = svc.formatExportJson(
      {
        collectedAt: 1,
        hostname: 'PC-SECRETO',
        adapters: [
          {
            name: 'Wi-Fi',
            description: 'Intel AX210',
            status: 'Up',
            macAddress: '11-22-33-44-55-66',
            linkSpeed: '866 Mbps',
            ipv4: ['10.0.0.5'],
            ipv6: ['fe80::1'],
            gateways: ['10.0.0.1'],
            dnsServers: ['1.1.1.1'],
            dhcpEnabled: true
          }
        ]
      },
      true
    );
    expect(json).not.toContain('PC-SECRETO');
    expect(json).not.toContain('11-22-33-44-55-66');
    expect(json).not.toContain('10.0.0.5');
    expect(json).toContain('[OCULTADO]');
  });
});
