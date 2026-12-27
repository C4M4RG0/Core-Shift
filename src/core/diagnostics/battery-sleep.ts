import { runScriptJson } from '@core/security/powershell';
import type { HardwareCollector } from '@core/hardware/collector';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type {
  BatteryHealthMetrics,
  BatterySleepReport,
  BatterySleepSourceStatus,
  BatteryTrendPoint,
  SleepEvent,
  SleepEventKind,
  SleepSession
} from '@shared/types/battery-sleep';
import type { SourceAccessStatus } from '@shared/types/reliability';

export interface RawBatteryInfo {
  hasBattery: boolean;
  name: string | null;
  manufacturer: string | null;
  serialNumber: string | null;
  chemistry: string | null;
  designCapacityMWh: number | null;
  fullChargeCapacityMWh: number | null;
  cycleCount: number | null;
  chargePct: number | null;
  acOnline: boolean | null;
  wmiStatus: SourceAccessStatus;
  wmiDetail: string | null;
}

export interface RawSleepEvent {
  recordId: number | null;
  source: string;
  eventId: number;
  timeCreated: string;
  message: string | null;
}

export interface RawBatterySleepPayload {
  days: number;
  windowStart: string;
  windowEnd: string;
  battery: RawBatteryInfo;
  events: RawSleepEvent[];
  sources: BatterySleepSourceStatus[];
}

export type BatterySleepFetcher = (days: number, maxEvents: number) => Promise<RawBatterySleepPayload>;

const defaultFetcher: BatterySleepFetcher = (days, maxEvents) =>
  runScriptJson<RawBatterySleepPayload>('battery-sleep', { Days: days, MaxEvents: maxEvents }, 25000);

export class BatterySleepService {
  constructor(
    private readonly fetcher: BatterySleepFetcher = defaultFetcher,
    private readonly hardware?: HardwareCollector,
    private readonly db?: CoreDatabase,
    private readonly logger?: AppLogger
  ) {}

  async query(daysParam = 14): Promise<BatterySleepReport> {
    const days = Math.min(Math.max(Math.trunc(daysParam || 14), 1), 30);

    const [sysInfo, cpuDetails] = await Promise.all([
      this.hardware ? this.hardware.getSystemInfo(false).catch(() => null) : Promise.resolve(null),
      this.hardware ? this.hardware.getCpuDetails().catch(() => null) : Promise.resolve(null)
    ]);

    const isDesktop = sysInfo ? sysInfo.board.chassis === 'desktop' && !sysInfo.board.hasBattery : false;

    let raw: RawBatterySleepPayload;
    try {
      raw = await this.fetcher(days, 120);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger?.warn('battery-sleep', 'Falha ao coletar bateria/suspensão', { error: msg });
      const now = new Date();
      raw = {
        days,
        windowStart: new Date(now.getTime() - days * 86400_000).toISOString(),
        windowEnd: now.toISOString(),
        battery: {
          hasBattery: false,
          name: null,
          manufacturer: null,
          serialNumber: null,
          chemistry: null,
          designCapacityMWh: null,
          fullChargeCapacityMWh: null,
          cycleCount: null,
          chargePct: null,
          acOnline: null,
          wmiStatus: 'unavailable',
          wmiDetail: msg
        },
        events: [],
        sources: [{ name: 'Bateria e Energia', status: 'unavailable', detail: msg }]
      };
    }

    const history = this.db ? this.db.listBatterySamples(90) : [];
    // "Nenhuma bateria" só vale quando a consulta respondeu; falha tem estado próprio
    const failedSource = raw.battery.hasBattery
      ? undefined
      : (raw.sources ?? []).find((s) => s.status !== 'ok' && /^(?:Win32_Battery|Bateria)/.test(s.name));
    const battery = analyzeBatteryHealth(raw.battery, isDesktop, history, Boolean(failedSource));

    // Registra nova amostra no histórico apenas se houver leitura válida e intervalo >= 1h da última amostra
    if (battery.status === 'ok' && this.db) {
      const last = history[history.length - 1];
      const now = Date.now();
      if (!last || now - last.ts >= 3600_000 || battery.batteryReplacedDetected) {
        const point: BatteryTrendPoint = {
          ts: now,
          batteryId: battery.batteryId,
          designCapacityMWh: battery.designCapacityMWh,
          fullChargeCapacityMWh: battery.fullChargeCapacityMWh,
          cycleCount: battery.cycleCount,
          healthPct: battery.healthPct
        };
        this.db.insertBatterySample(point);
        history.push(point);
      }
    }

    const sleepEvents = normalizeSleepEvents(raw.events ?? []);
    const sleepSessions = pairSleepSessions(sleepEvents);

    return {
      collectedAt: Date.now(),
      days,
      windowStart: raw.windowStart,
      windowEnd: raw.windowEnd,
      isDesktop: isDesktop && !raw.battery.hasBattery,
      powerPlan: cpuDetails?.powerPlan ?? { guid: null, name: null },
      battery,
      trend: history,
      sleepEvents,
      sleepSessions,
      sources: raw.sources ?? []
    };
  }
}

export function analyzeBatteryHealth(
  raw: RawBatteryInfo,
  isDesktop: boolean,
  history: readonly BatteryTrendPoint[] = [],
  queryFailed = false
): BatteryHealthMetrics {
  const batteryId = buildBatteryId(raw);

  if (!raw.hasBattery) {
    return {
      status: isDesktop ? 'desktop-no-battery' : queryFailed ? 'unavailable' : 'no-battery',
      statusReason: isDesktop
        ? 'Computador desktop identificado sem bateria instalada. Métricas de desgaste de bateria aplicam-se apenas a notebooks ou dispositivos com bateria ACPI.'
        : queryFailed
          ? 'Não foi possível consultar a bateria: o Windows não respondeu. Isso não significa que o computador não tem bateria.'
          : 'Nenhuma bateria reportada pelo Windows (Win32_Battery).',
      batteryId: null,
      name: null,
      manufacturer: null,
      serialNumber: null,
      chemistry: null,
      designCapacityMWh: null,
      fullChargeCapacityMWh: null,
      healthPct: null,
      wearPct: null,
      cycleCount: null,
      chargePct: null,
      acOnline: null,
      batteryReplacedDetected: false,
      batteryReplacedNote: null,
      source: 'Win32_Battery'
    };
  }

  // Trata separadamente zero inválido (<= 0) vs. ausência de dados (null)
  const rawDesign = raw.designCapacityMWh;
  const rawFull = raw.fullChargeCapacityMWh;
  const designZeroInvalid = rawDesign !== null && (!Number.isFinite(rawDesign) || rawDesign <= 0);
  const fullZeroInvalid = rawFull !== null && (!Number.isFinite(rawFull) || rawFull <= 0);

  const designMWh = rawDesign !== null && Number.isFinite(rawDesign) && rawDesign > 0 ? Math.round(rawDesign) : null;
  const fullMWh = rawFull !== null && Number.isFinite(rawFull) && rawFull > 0 ? Math.round(rawFull) : null;
  const cycles = raw.cycleCount !== null && Number.isFinite(raw.cycleCount) && raw.cycleCount > 0 ? Math.trunc(raw.cycleCount) : null;

  let status: BatteryHealthMetrics['status'] = 'ok';
  let statusReason = 'Leituras de capacidade de projeto e carga máxima obtidas com sucesso.';

  if (designZeroInvalid || fullZeroInvalid) {
    status = 'invalid-zero';
    statusReason =
      'O firmware/ACPI reportou valor zero ou inválido para capacidade da bateria. O percentual de desgaste foi omitido para evitar cálculo incorreto.';
  } else if (designMWh === null || fullMWh === null) {
    if (raw.wmiStatus === 'access-denied') {
      status = 'access-denied';
      statusReason =
        raw.wmiDetail ??
        'Acesso negado ao namespace root/wmi para ler a capacidade detalhada da bateria. O percentual de desgaste não foi calculado.';
    } else {
      status = 'missing-readings';
      statusReason =
        'Capacidade de projeto ou capacidade de carga máxima indisponível neste dispositivo. O percentual de desgaste exige ambas as leituras válidas.';
    }
  }

  // Só calcula saúde/desgaste quando AMBAS as leituras são válidas e > 0
  let healthPct: number | null = null;
  let wearPct: number | null = null;
  if (status === 'ok' && designMWh !== null && fullMWh !== null) {
    const ratio = (fullMWh / designMWh) * 100;
    healthPct = Math.round(Math.min(100, Math.max(0, ratio)) * 10) / 10;
    wearPct = Math.round(Math.max(0, 100 - healthPct) * 10) / 10;
  }

  // Detecção de troca de bateria comparando com leituras válidas anteriores
  let batteryReplacedDetected = false;
  let batteryReplacedNote: string | null = null;
  const prevValid = [...history].reverse().find((p) => p.fullChargeCapacityMWh !== null && p.fullChargeCapacityMWh > 0);
  if (prevValid) {
    if (batteryId && prevValid.batteryId && batteryId !== prevValid.batteryId) {
      batteryReplacedDetected = true;
      batteryReplacedNote = `Identificador da bateria mudou em relação ao histórico anterior (${prevValid.batteryId} → ${batteryId}), indicando possível troca de bateria.`;
    } else if (
      fullMWh !== null &&
      prevValid.fullChargeCapacityMWh !== null &&
      fullMWh > prevValid.fullChargeCapacityMWh * 1.15
    ) {
      batteryReplacedDetected = true;
      batteryReplacedNote = `Aumento expressivo na capacidade máxima registrada (${prevValid.fullChargeCapacityMWh} mWh → ${fullMWh} mWh), indicando possível troca ou recalibração de bateria.`;
    }
  }

  return {
    status,
    statusReason,
    batteryId,
    name: raw.name,
    manufacturer: raw.manufacturer,
    serialNumber: raw.serialNumber,
    chemistry: raw.chemistry,
    designCapacityMWh: designMWh,
    fullChargeCapacityMWh: fullMWh,
    healthPct,
    wearPct,
    cycleCount: cycles,
    chargePct: raw.chargePct !== null && raw.chargePct >= 0 && raw.chargePct <= 100 ? raw.chargePct : null,
    acOnline: raw.acOnline,
    batteryReplacedDetected,
    batteryReplacedNote,
    source: raw.wmiStatus === 'ok' ? 'Win32_Battery + root/wmi' : 'Win32_Battery'
  };
}

function buildBatteryId(raw: RawBatteryInfo): string | null {
  const parts = [raw.manufacturer, raw.serialNumber, raw.name].filter((s): s is string => Boolean(s && s.trim()));
  if (parts.length === 0) return null;
  return parts.join('::');
}

export function extractWakeSource(message: string | null): string | null {
  if (!message) return null;
  const patterns = [
    /Origem da Ativa[çc][ãa]o:\s*([^\r\n]+)/i,
    /Wake Source:\s*([^\r\n]+)/i
  ];
  for (const rx of patterns) {
    const m = message.match(rx);
    if (m?.[1]) return m[1].trim();
  }
  return null;
}

export function normalizeSleepEvents(rawEvents: readonly RawSleepEvent[]): SleepEvent[] {
  const seen = new Set<string>();
  const out: SleepEvent[] = [];

  for (const raw of rawEvents) {
    const ts = Date.parse(raw.timeCreated);
    if (!Number.isFinite(ts)) continue;

    const uid =
      raw.recordId !== null && Number.isFinite(raw.recordId)
        ? `System:${raw.recordId}`
        : `System:${raw.source}:${raw.eventId}:${ts}`;
    if (seen.has(uid)) continue;
    seen.add(uid);

    const src = raw.source.toLowerCase();
    let kind: SleepEventKind | null = null;
    let summary = '';
    let wakeSource: string | null = null;

    if (src === 'microsoft-windows-kernel-power' && raw.eventId === 42) {
      kind = 'sleep';
      summary = 'Sistema entrou em suspensão (S3 / Kernel-Power 42)';
    } else if (src === 'microsoft-windows-kernel-power' && raw.eventId === 107) {
      kind = 'resume';
      summary = 'Sistema retomou da suspensão (Kernel-Power 107)';
    } else if (src === 'microsoft-windows-power-troubleshooter' && raw.eventId === 1) {
      kind = 'resume';
      wakeSource = extractWakeSource(raw.message);
      summary = wakeSource
        ? `Retomada da suspensão — origem: ${wakeSource}`
        : 'Sistema retomou de estado de baixo consumo (Power-Troubleshooter 1)';
    } else if (src === 'microsoft-windows-kernel-power' && raw.eventId === 506) {
      kind = 'modern-standby-enter';
      summary = 'Sistema entrou em Modern Standby (Kernel-Power 506)';
    } else if (src === 'microsoft-windows-kernel-power' && raw.eventId === 507) {
      kind = 'modern-standby-exit';
      summary = 'Sistema saiu de Modern Standby (Kernel-Power 507)';
    }

    if (!kind) continue;
    out.push({
      uid,
      ts,
      timeCreated: raw.timeCreated,
      kind,
      source: raw.source,
      eventId: raw.eventId,
      wakeSource,
      summary
    });
  }

  return out.sort((a, b) => b.ts - a.ts);
}

export function pairSleepSessions(eventsDesc: readonly SleepEvent[]): SleepSession[] {
  const asc = [...eventsDesc].sort((a, b) => a.ts - b.ts);
  const sessions: SleepSession[] = [];
  let openSleep: SleepEvent | null = null;

  for (const ev of asc) {
    if (ev.kind === 'sleep' || ev.kind === 'modern-standby-enter') {
      openSleep = ev;
      continue;
    }

    if ((ev.kind === 'resume' || ev.kind === 'modern-standby-exit') && openSleep) {
      const durationMs = ev.ts - openSleep.ts;
      if (durationMs >= 0 && durationMs <= 14 * 86400_000) {
        const mode = openSleep.kind === 'modern-standby-enter' ? 'modern-standby' : 's3';
        // Se já criamos uma sessão muito próxima (Kernel-Power 107 + Power-Troubleshooter 1 juntos), apenas enriquece o wakeSource
        const lastSession = sessions[sessions.length - 1];
        if (lastSession && lastSession.sleepTime === openSleep.timeCreated) {
          if (!lastSession.wakeSource && ev.wakeSource) {
            lastSession.wakeSource = ev.wakeSource;
          }
          continue;
        }
        sessions.push({
          id: `${openSleep.uid}->${ev.uid}`,
          mode,
          sleepTime: openSleep.timeCreated,
          resumeTime: ev.timeCreated,
          durationMinutes: Math.max(1, Math.round(durationMs / 60_000)),
          wakeSource: ev.wakeSource,
          drainNote: null,
          source: `${openSleep.source} / ${ev.source}`
        });
      }
      // Mantém openSleep brevemente se este foi Kernel-Power 107 sem wakeSource para permitir enriquecimento pelo Power-Troubleshooter 1
      if (ev.eventId !== 107) {
        openSleep = null;
      }
    }
  }

  return sessions.reverse();
}
