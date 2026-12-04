/**
 * Tipos da Central de Confiabilidade do Windows (somente leitura).
 * Separa rigorosamente:
 *  - evento observado (fato registrado pelo log do Windows)
 *  - correlação temporal (eventos próximos no tempo, sem causalidade comprovada)
 *  - causa (desconhecida quando o evento apenas relata o sintoma, ex.: Kernel-Power 41)
 */

export type ReliabilitySeverity = 'critical' | 'error' | 'warning' | 'info';

export type ReliabilityCategory =
  | 'app-crash'
  | 'unexpected-shutdown'
  | 'hardware-storage'
  | 'other';

export type CauseCertainty = 'unknown' | 'reported-faulting-component' | 'needs-investigation';

export interface ReliabilityEvent {
  /** Identificador determinístico para deduplicação (logName:recordId ou fallback). */
  uid: string;
  recordId: number | null;
  logName: 'Application' | 'System' | string;
  source: string;
  eventId: number;
  timeCreated: string;
  ts: number;
  severity: ReliabilitySeverity;
  category: ReliabilityCategory;
  /** Título curto normalizado sobre o fato observado. */
  summary: string;
  /** Mensagem original do evento (truncada de forma segura). */
  message: string | null;
  /** Nome do aplicativo/módulo quando reportado pelo evento (ex.: AppError 1000). */
  subject: string | null;
  /** Fato observado vs. status de causalidade. */
  epistemology: {
    observation: string;
    causeStatus: CauseCertainty;
    causeNote: string;
  };
}

export interface ReliabilityEventGroup {
  groupKey: string;
  category: ReliabilityCategory;
  severity: ReliabilitySeverity;
  logName: string;
  source: string;
  eventId: number;
  subject: string | null;
  summary: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
  firstTs: number;
  lastTs: number;
  epistemology: ReliabilityEvent['epistemology'];
  sampleMessage: string | null;
  eventUids: string[];
}

export interface TemporalCorrelation {
  id: string;
  kind: 'temporal-correlation';
  /** Nunca afirmar causa confirmada apenas por proximidade temporal. */
  label: string;
  note: string;
  windowMinutes: number;
  deltaSeconds: number;
  anchorEventUid: string;
  relatedEventUid: string;
  anchorSummary: string;
  relatedSummary: string;
  anchorTime: string;
  relatedTime: string;
}

export type SourceAccessStatus = 'ok' | 'unavailable' | 'access-denied' | 'error';

export interface ReliabilitySourceStatus {
  logName: string;
  description: string;
  status: SourceAccessStatus;
  eventsRead: number;
  detail: string | null;
}

export interface ReliabilityQuery {
  days: number;
  category?: ReliabilityCategory | 'all';
  source?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface ReliabilityReport {
  collectedAt: number;
  days: number;
  windowStart: string;
  windowEnd: string;
  totalEvents: number;
  totalGroups: number;
  page: number;
  pageSize: number;
  groups: ReliabilityEventGroup[];
  /** Lista paginada dos eventos individuais (ordenada do mais recente ao mais antigo). */
  events: ReliabilityEvent[];
  correlations: TemporalCorrelation[];
  sources: ReliabilitySourceStatus[];
  availableSources: string[];
  summaryCounts: {
    appCrash: number;
    unexpectedShutdown: number;
    hardwareStorage: number;
    other: number;
  };
}

export interface ReliabilityExportOptions {
  includeComputerName: boolean;
  includeMessages: boolean;
  includeCorrelations: boolean;
  includeSourceStatus: boolean;
  maxGroups: number;
}
