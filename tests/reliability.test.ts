import { describe, expect, it } from 'vitest';
import {
  formatReliabilityExport,
  ReliabilityService,
  type RawReliabilityPayload
} from '@core/diagnostics/reliability';

const BASE_TIME = Date.parse('2026-12-03T18:00:00.000Z');

function makePayload(): RawReliabilityPayload {
  return {
    days: 14,
    windowStart: new Date(BASE_TIME - 14 * 86400_000).toISOString(),
    windowEnd: new Date(BASE_TIME).toISOString(),
    events: [
      // Duplicado com mesmo recordId (deve ser deduplicado)
      {
        recordId: 101,
        logName: 'Application',
        source: 'Application Error',
        eventId: 1000,
        level: 2,
        timeCreated: new Date(BASE_TIME - 60_000).toISOString(),
        message: 'Nome do aplicativo com falha: game.exe, versão: 1.0.0.0'
      },
      {
        recordId: 101,
        logName: 'Application',
        source: 'Application Error',
        eventId: 1000,
        level: 2,
        timeCreated: new Date(BASE_TIME - 60_000).toISOString(),
        message: 'Nome do aplicativo com falha: game.exe, versão: 1.0.0.0'
      },
      // Segunda ocorrência real do mesmo aplicativo -> deve agrupar (count = 2)
      {
        recordId: 102,
        logName: 'Application',
        source: 'Application Error',
        eventId: 1000,
        level: 2,
        timeCreated: new Date(BASE_TIME - 3600_000).toISOString(),
        message: 'Faulting application name: game.exe, version: 1.0.0.0'
      },
      // Reinicialização inesperada (Kernel-Power 41)
      {
        recordId: 201,
        logName: 'System',
        source: 'Microsoft-Windows-Kernel-Power',
        eventId: 41,
        level: 1,
        timeCreated: new Date(BASE_TIME - 120_000).toISOString(),
        message: 'O sistema foi reiniciado sem um desligamento correto primeiro.'
      },
      // Evento de disco 90 segundos antes do Kernel-Power 41 -> correlação temporal (não causa!)
      {
        recordId: 200,
        logName: 'System',
        source: 'disk',
        eventId: 153,
        level: 3,
        timeCreated: new Date(BASE_TIME - 210_000).toISOString(),
        message: 'A operação de E/S no endereço de bloco lógico foi repetida.'
      }
    ],
    sources: [
      { logName: 'Application', description: 'Apps', status: 'ok', eventsRead: 3, detail: null },
      { logName: 'System', description: 'Desligamentos', status: 'ok', eventsRead: 2, detail: null },
      {
        logName: 'Security',
        description: 'Fonte restrita',
        status: 'access-denied',
        eventsRead: 0,
        detail: 'Permissão insuficiente'
      }
    ]
  };
}

describe('Central de Confiabilidade do Windows', () => {
  it('deduplica eventos repetidos, agrupa ocorrências e diferencia fato observado de causa', async () => {
    const service = new ReliabilityService(async () => makePayload());
    const report = await service.query({ days: 14, page: 1, pageSize: 20 });

    // 5 brutos com 1 duplicado -> 4 eventos reais
    expect(report.totalEvents).toBe(4);
    expect(report.summaryCounts.appCrash).toBe(2);
    expect(report.summaryCounts.unexpectedShutdown).toBe(1);
    expect(report.summaryCounts.hardwareStorage).toBe(1);

    // Agrupamento do game.exe (2 ocorrências)
    const gameGroup = report.groups.find((g) => g.subject === 'game.exe');
    expect(gameGroup).toBeDefined();
    expect(gameGroup?.count).toBe(2);

    // Kernel-Power 41 comprova desligamento irregular mas causa permanece desconhecida
    const kp41 = report.events.find((e) => e.eventId === 41);
    expect(kp41?.epistemology.causeStatus).toBe('unknown');
    expect(kp41?.epistemology.causeNote).toMatch(/desconhecida/i);

    // Correlação temporal entre disk 153 e Kernel-Power 41 sem afirmar causalidade
    expect(report.correlations.length).toBeGreaterThanOrEqual(1);
    const diskCorr = report.correlations.find((c) => c.relatedSummary.includes('disk'));
    expect(diskCorr?.kind).toBe('temporal-correlation');
    expect(diskCorr?.deltaSeconds).toBe(90);
    expect(diskCorr?.note).toMatch(/não comprova/i);
  });

  it('mantém funcionalidade quando o serviço de eventos está indisponível', async () => {
    const service = new ReliabilityService(async () => {
      throw new Error('Serviço EventLog indisponível');
    });
    const report = await service.query({ days: 7 });

    expect(report.totalEvents).toBe(0);
    expect(report.sources[0]?.status).toBe('unavailable');
    expect(report.sources[0]?.detail).toContain('EventLog indisponível');
  });

  it('respeita controles de privacidade e campos incluídos na prévia de exportação', async () => {
    const service = new ReliabilityService(async () => makePayload());
    const report = await service.query({ days: 14 });

    const textHidden = formatReliabilityExport(
      report,
      {
        includeComputerName: false,
        includeMessages: false,
        includeCorrelations: false,
        includeSourceStatus: false,
        maxGroups: 10
      },
      'PC-SECRETO-01'
    );
    expect(textHidden).not.toContain('PC-SECRETO-01');
    expect(textHidden).not.toContain('Mensagem (amostra):');
    expect(textHidden).not.toContain('## Correlações temporais');

    const textFull = formatReliabilityExport(
      report,
      {
        includeComputerName: true,
        includeMessages: true,
        includeCorrelations: true,
        includeSourceStatus: true,
        maxGroups: 10
      },
      'PC-SECRETO-01'
    );
    expect(textFull).toContain('PC-SECRETO-01');
    expect(textFull).toContain('Mensagem (amostra):');
    expect(textFull).toContain('## Correlações temporais');
    expect(textFull).toContain('## Status das fontes consultadas');
  });
});
