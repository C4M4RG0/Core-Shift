import { runScriptJson } from '@core/security/powershell';
import type { AppLogger } from '@core/storage/logger';
import type {
  ReliabilityCategory,
  ReliabilityEvent,
  ReliabilityEventGroup,
  ReliabilityExportOptions,
  ReliabilityQuery,
  ReliabilityReport,
  ReliabilitySeverity,
  ReliabilitySourceStatus,
  TemporalCorrelation
} from '@shared/types/reliability';

export interface RawWinEvent {
  recordId: number | null;
  logName: string;
  source: string;
  eventId: number;
  level: number;
  timeCreated: string;
  message: string | null;
}

export interface RawReliabilityPayload {
  days: number;
  windowStart: string;
  windowEnd: string;
  events: RawWinEvent[];
  sources: ReliabilitySourceStatus[];
}

export type ReliabilityFetcher = (days: number, maxPerSource: number) => Promise<RawReliabilityPayload>;

const defaultFetcher: ReliabilityFetcher = (days, maxPerSource) =>
  runScriptJson<RawReliabilityPayload>('reliability-events', { Days: days, MaxPerSource: maxPerSource }, 25000);

export class ReliabilityService {
  constructor(
    private readonly fetcher: ReliabilityFetcher = defaultFetcher,
    private readonly logger?: AppLogger
  ) {}

  async query(params: ReliabilityQuery): Promise<ReliabilityReport> {
    const days = Math.min(Math.max(Math.trunc(params.days || 14), 1), 30);
    const page = Math.max(Math.trunc(params.page ?? 1), 1);
    const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 25), 5), 100);

    let raw: RawReliabilityPayload;
    try {
      raw = await this.fetcher(days, 120);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger?.warn('reliability', 'Falha ao consultar logs de confiabilidade', { error: msg });
      const now = new Date();
      const start = new Date(now.getTime() - days * 86400_000);
      raw = {
        days,
        windowStart: start.toISOString(),
        windowEnd: now.toISOString(),
        events: [],
        sources: [
          {
            logName: 'Windows Event Log',
            description: 'Consulta ao serviço de eventos do Windows',
            status: 'unavailable',
            eventsRead: 0,
            detail: msg
          }
        ]
      };
    }

    const normalized = deduplicateAndNormalize(raw.events ?? []);
    const availableSources = Array.from(new Set(normalized.map((e) => e.source))).sort((a, b) =>
      a.localeCompare(b, 'pt-BR')
    );

    const summaryCounts = {
      appCrash: 0,
      unexpectedShutdown: 0,
      hardwareStorage: 0,
      other: 0
    };
    for (const ev of normalized) {
      if (ev.category === 'app-crash') summaryCounts.appCrash += 1;
      else if (ev.category === 'unexpected-shutdown') summaryCounts.unexpectedShutdown += 1;
      else if (ev.category === 'hardware-storage') summaryCounts.hardwareStorage += 1;
      else summaryCounts.other += 1;
    }

    // Filtragem
    const search = (params.search ?? '').trim().toLowerCase();
    const filtered = normalized.filter((ev) => {
      if (params.category && params.category !== 'all' && ev.category !== params.category) return false;
      if (params.source && params.source !== 'all' && ev.source !== params.source) return false;
      if (search) {
        const hay = `${ev.source} ${ev.eventId} ${ev.summary} ${ev.subject ?? ''} ${ev.message ?? ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const groups = groupReliabilityEvents(filtered);
    const correlations = findTemporalCorrelations(filtered, 10);

    const offset = (page - 1) * pageSize;
    const pagedEvents = filtered.slice(offset, offset + pageSize);

    return {
      collectedAt: Date.now(),
      days,
      windowStart: raw.windowStart,
      windowEnd: raw.windowEnd,
      totalEvents: filtered.length,
      totalGroups: groups.length,
      page,
      pageSize,
      groups,
      events: pagedEvents,
      correlations,
      sources: raw.sources ?? [],
      availableSources,
      summaryCounts
    };
  }
}

export function mapLevelToSeverity(level: number, eventId: number): ReliabilitySeverity {
  if (level === 1 || eventId === 41) return 'critical';
  if (level === 2) return 'error';
  if (level === 3) return 'warning';
  return 'info';
}

export function classifyEvent(raw: RawWinEvent): {
  category: ReliabilityCategory;
  subject: string | null;
  summary: string;
  epistemology: ReliabilityEvent['epistemology'];
} {
  const src = raw.source.toLowerCase();
  const id = raw.eventId;
  const msg = raw.message ?? '';

  // Reinicializações inesperadas / BugCheck
  if (src === 'microsoft-windows-kernel-power' && id === 41) {
    return {
      category: 'unexpected-shutdown',
      subject: null,
      summary: 'Reinicialização inesperada (Kernel-Power 41)',
      epistemology: {
        observation: 'O Windows registrou que o sistema reiniciou sem um desligamento limpo prévio.',
        causeStatus: 'unknown',
        causeNote:
          'Desligamento irregular comprovado pelo log; a causa raiz permanece desconhecida (pode envolver energia, travamento de driver, hardware ou reinício forçado).'
      }
    };
  }

  if (src === 'eventlog' && id === 6008) {
    return {
      category: 'unexpected-shutdown',
      subject: null,
      summary: 'Desligamento anterior inesperado (EventLog 6008)',
      epistemology: {
        observation: 'O serviço EventLog confirmou que o desligamento anterior do sistema não foi esperado.',
        causeStatus: 'unknown',
        causeNote: 'Evento comprova a ocorrência do desligamento inesperado, mas não determina a causa.'
      }
    };
  }

  if ((src === 'bugcheck' || src === 'microsoft-windows-wer-systemerrorreporting') && id === 1001) {
    return {
      category: 'unexpected-shutdown',
      subject: null,
      summary: 'Reinício após erro crítico do sistema (BugCheck 1001)',
      epistemology: {
        observation: 'O Windows registrou uma parada crítica (BugCheck / tela azul) com código de verificação.',
        causeStatus: 'needs-investigation',
        causeNote:
          'O código de parada indica o tipo de falha no kernel, mas a confirmação do culpado exige análise do dump de memória.'
      }
    };
  }

  // Falhas e travamentos de aplicativos
  if (src === 'application error' && id === 1000) {
    const appName = extractFaultingApp(msg);
    return {
      category: 'app-crash',
      subject: appName,
      summary: appName ? `Falha de aplicativo: ${appName}` : 'Falha de aplicativo (Event 1000)',
      epistemology: {
        observation: appName
          ? `O processo "${appName}" foi encerrado com erro registrado no log Application.`
          : 'Um aplicativo foi encerrado com erro registrado no log Application.',
        causeStatus: 'reported-faulting-component',
        causeNote:
          'O log identifica o executável e o módulo onde ocorreu a exceção, mas a origem pode estar em plugin, biblioteca externa ou driver.'
      }
    };
  }

  if (src === 'application hang' && id === 1002) {
    const appName = extractHangingApp(msg);
    return {
      category: 'app-crash',
      subject: appName,
      summary: appName ? `Aplicativo deixou de responder: ${appName}` : 'Aplicativo travou (Event 1002)',
      epistemology: {
        observation: appName
          ? `O aplicativo "${appName}" parou de interagir com o Windows e foi fechado.`
          : 'Um aplicativo parou de responder ao Windows.',
        causeStatus: 'reported-faulting-component',
        causeNote: 'Registra o travamento do processo; a causa pode estar em I/O bloqueado, GPU ou bug interno.'
      }
    };
  }

  // Hardware e armazenamento
  if (
    src === 'disk' ||
    src === 'ntfs' ||
    src === 'microsoft-windows-ntfs' ||
    src === 'storahci' ||
    src === 'stornvme' ||
    src === 'microsoft-windows-whea-logger'
  ) {
    const isWhea = src === 'microsoft-windows-whea-logger';
    return {
      category: 'hardware-storage',
      subject: raw.source,
      summary: isWhea
        ? `Alerta de hardware corrigido/reportado (WHEA ${id})`
        : `Evento de armazenamento (${raw.source} ${id})`,
      epistemology: {
        observation: isWhea
          ? `O WHEA-Logger registrou o evento de hardware ${id}.`
          : `O subsistema de armazenamento (${raw.source}) registrou o evento ${id}.`,
        causeStatus: 'needs-investigation',
        causeNote:
          'Indica anomalia observada pelo driver/firmware; requer verificação de cabos, saúde SMART, driver ou estabilidade de energia.'
      }
    };
  }

  return {
    category: 'other',
    subject: null,
    summary: `${raw.source} (Evento ${id})`,
    epistemology: {
      observation: `Evento ${id} registrado pela origem ${raw.source}.`,
      causeStatus: 'unknown',
      causeNote: 'Evento informativo ou genérico sem causalidade inferida.'
    }
  };
}

export function extractFaultingApp(message: string): string | null {
  const patterns = [
    /Nome do aplicativo com falha:\s*([^,\r\n]+)/i,
    /Faulting application name:\s*([^,\r\n]+)/i
  ];
  for (const rx of patterns) {
    const m = message.match(rx);
    if (m?.[1]) return m[1].trim();
  }
  return null;
}

export function extractHangingApp(message: string): string | null {
  const patterns = [
    /O programa\s+([^\s,\r\n]+)\s+vers/i,
    /The program\s+([^\s,\r\n]+)\s+version/i
  ];
  for (const rx of patterns) {
    const m = message.match(rx);
    if (m?.[1]) return m[1].trim();
  }
  return null;
}

export function deduplicateAndNormalize(rawEvents: readonly RawWinEvent[]): ReliabilityEvent[] {
  const seen = new Set<string>();
  const out: ReliabilityEvent[] = [];

  for (const raw of rawEvents) {
    const ts = Date.parse(raw.timeCreated);
    const safeTs = Number.isFinite(ts) ? ts : 0;
    const uid =
      raw.recordId !== null && Number.isFinite(raw.recordId)
        ? `${raw.logName}:${raw.recordId}`
        : `${raw.logName}:${raw.source}:${raw.eventId}:${safeTs}`;

    if (seen.has(uid)) continue;
    seen.add(uid);

    const classified = classifyEvent(raw);
    out.push({
      uid,
      recordId: raw.recordId,
      logName: raw.logName,
      source: raw.source,
      eventId: raw.eventId,
      timeCreated: raw.timeCreated,
      ts: safeTs,
      severity: mapLevelToSeverity(raw.level, raw.eventId),
      category: classified.category,
      summary: classified.summary,
      message: raw.message,
      subject: classified.subject,
      epistemology: classified.epistemology
    });
  }

  out.sort((a, b) => b.ts - a.ts);
  return out;
}

export function groupReliabilityEvents(events: readonly ReliabilityEvent[]): ReliabilityEventGroup[] {
  const map = new Map<string, ReliabilityEventGroup>();

  for (const ev of events) {
    const sig = (ev.subject ?? ev.summary).toLowerCase();
    const key = `${ev.logName}|${ev.source}|${ev.eventId}|${sig}`;
    const existing = map.get(key);

    if (!existing) {
      map.set(key, {
        groupKey: key,
        category: ev.category,
        severity: ev.severity,
        logName: ev.logName,
        source: ev.source,
        eventId: ev.eventId,
        subject: ev.subject,
        summary: ev.summary,
        count: 1,
        firstSeen: ev.timeCreated,
        lastSeen: ev.timeCreated,
        firstTs: ev.ts,
        lastTs: ev.ts,
        epistemology: ev.epistemology,
        sampleMessage: ev.message,
        eventUids: [ev.uid]
      });
    } else {
      existing.count += 1;
      existing.eventUids.push(ev.uid);
      if (ev.ts < existing.firstTs) {
        existing.firstTs = ev.ts;
        existing.firstSeen = ev.timeCreated;
      }
      if (ev.ts > existing.lastTs) {
        existing.lastTs = ev.ts;
        existing.lastSeen = ev.timeCreated;
        if (ev.message) existing.sampleMessage = ev.message;
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => b.lastTs - a.lastTs);
}

/**
 * Identifica apenas proximidade temporal entre eventos de categorias distintas
 * (ex.: erro de disco/WHEA ou falha de app perto de reinicialização inesperada).
 * Nunca rotula como causa confirmada.
 */
export function findTemporalCorrelations(
  events: readonly ReliabilityEvent[],
  windowMinutes = 10
): TemporalCorrelation[] {
  const windowMs = windowMinutes * 60_000;
  const anchors = events.filter((e) => e.category === 'unexpected-shutdown');
  const others = events.filter((e) => e.category !== 'unexpected-shutdown');
  const correlations: TemporalCorrelation[] = [];
  const seenPairs = new Set<string>();

  for (const anchor of anchors) {
    for (const rel of others) {
      const deltaMs = Math.abs(anchor.ts - rel.ts);
      if (deltaMs > windowMs) continue;
      const pairKey = `${anchor.uid}|${rel.uid}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const deltaSeconds = Math.round(deltaMs / 1000);
      correlations.push({
        id: pairKey,
        kind: 'temporal-correlation',
        label: `Proximidade temporal (${deltaSeconds}s)`,
        note: 'Eventos ocorreram próximos no tempo. Isso representa apenas correlação temporal e não comprova relação de causa e efeito.',
        windowMinutes,
        deltaSeconds,
        anchorEventUid: anchor.uid,
        relatedEventUid: rel.uid,
        anchorSummary: anchor.summary,
        relatedSummary: rel.summary,
        anchorTime: anchor.timeCreated,
        relatedTime: rel.timeCreated
      });
    }
  }

  return correlations.slice(0, 25);
}

export function formatReliabilityExport(
  report: ReliabilityReport,
  options: ReliabilityExportOptions,
  computerName?: string | null
): string {
  const lines: string[] = [];
  lines.push('# Resumo — Central de Confiabilidade (CoreShift)');
  lines.push(`Gerado em: ${new Date(report.collectedAt).toLocaleString('pt-BR')}`);
  lines.push(`Período analisado: últimos ${report.days} dia(s) (${report.windowStart} até ${report.windowEnd})`);
  if (options.includeComputerName && computerName) {
    lines.push(`Computador: ${computerName}`);
  }
  lines.push(
    `Totais filtrados: ${report.totalEvents} evento(s) em ${report.totalGroups} grupo(s) ` +
      `(Falhas de app: ${report.summaryCounts.appCrash}, Reinicializações inesperadas: ${report.summaryCounts.unexpectedShutdown}, Hardware/armazenamento: ${report.summaryCounts.hardwareStorage}).`
  );
  lines.push('');

  const limit = Math.min(Math.max(Math.trunc(options.maxGroups || 20), 1), 100);
  lines.push(`## Ocorrências agrupadas (até ${limit})`);
  if (report.groups.length === 0) {
    lines.push('- Nenhum evento encontrado com os filtros atuais.');
  } else {
    for (const g of report.groups.slice(0, limit)) {
      lines.push(
        `- [${g.severity.toUpperCase()}] ${g.summary} — ${g.count}x ` +
          `(Origem: ${g.source} / ID ${g.eventId} / Log ${g.logName} | Última: ${g.lastSeen})`
      );
      lines.push(`  Observação: ${g.epistemology.observation}`);
      lines.push(`  Causalidade: ${g.epistemology.causeNote}`);
      if (options.includeMessages && g.sampleMessage) {
        lines.push(`  Mensagem (amostra): ${g.sampleMessage.replace(/\s+/g, ' ').slice(0, 260)}`);
      }
    }
  }

  if (options.includeCorrelations) {
    lines.push('');
    lines.push('## Correlações temporais (não comprovam causa)');
    if (report.correlations.length === 0) {
      lines.push('- Nenhuma proximidade temporal relevante identificada na janela de 10 minutos.');
    } else {
      for (const c of report.correlations) {
        lines.push(`- ${c.label}: "${c.relatedSummary}" (${c.relatedTime}) próximo a "${c.anchorSummary}" (${c.anchorTime})`);
        lines.push(`  Nota: ${c.note}`);
      }
    }
  }

  if (options.includeSourceStatus) {
    lines.push('');
    lines.push('## Status das fontes consultadas');
    for (const s of report.sources) {
      lines.push(`- ${s.logName} (${s.description}): ${s.status} — ${s.eventsRead} evento(s)${s.detail ? ` (${s.detail})` : ''}`);
    }
  }

  return lines.join('\n');
}
