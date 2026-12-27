import { randomUUID } from 'node:crypto';
import type { HardwareCollector } from '@core/hardware/collector';
import type { ReliabilityService } from '@core/diagnostics/reliability';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type { SettingsStore } from '@core/storage/settings';
import type { SystemMonitor } from '@core/system-monitor/monitor';
import type {
  AlertEventRecord,
  AlertMetricKind,
  AlertRule,
  AlertRuleInput,
  AlertRuleStatus,
  AlertsSnapshot
} from '@shared/types/alerts';
import type { MonitorSample } from '@shared/types/system';

export interface AlertReadings {
  cpuPct: number | null;
  memoryPct: number | null;
  thermalC: number | null;
  volumesFreeGb: Record<string, number>;
  reliabilityFailures24h: number | null;
}

export const METRIC_META: Record<
  AlertMetricKind,
  { label: string; unit: string; comparator: 'gte' | 'lte' }
> = {
  memory_pct: { label: 'Uso de memória RAM', unit: '%', comparator: 'gte' },
  cpu_pct: { label: 'Uso de CPU', unit: '%', comparator: 'gte' },
  disk_free_gb: { label: 'Espaço livre em disco', unit: 'GB', comparator: 'lte' },
  thermal_c: { label: 'Temperatura ACPI', unit: '°C', comparator: 'gte' },
  reliability_failures: { label: 'Falhas do Windows (24h)', unit: 'eventos', comparator: 'gte' }
};

interface InternalRuleState {
  pendingSince: number | null;
  firing: boolean;
  /** O disparo atual foi avisado; sem aviso (intervalo de espera), a recuperação também não avisa. */
  notified: boolean;
  lastTriggeredAt: number | null;
  lastResolvedAt: number | null;
  windowSamples: number[];
}

/**
 * Avaliador determinístico de regras de alerta.
 * Não possui timers internos: aceita `now` explicitamente para máxima testabilidade.
 */
export class AlertEvaluator {
  private readonly states = new Map<string, InternalRuleState>();

  resetRule(ruleId: string): void {
    this.states.delete(ruleId);
  }

  evaluate(
    rules: readonly AlertRule[],
    readings: AlertReadings,
    now: number
  ): { statuses: AlertRuleStatus[]; events: AlertEventRecord[] } {
    const statuses: AlertRuleStatus[] = [];
    const events: AlertEventRecord[] = [];
    const activeIds = new Set(rules.map((r) => r.id));

    for (const id of this.states.keys()) {
      if (!activeIds.has(id)) this.states.delete(id);
    }

    for (const rule of rules) {
      const meta = METRIC_META[rule.metric];
      let st = this.states.get(rule.id);
      if (!st) {
        st = {
          pendingSince: null,
          firing: false,
          notified: false,
          lastTriggeredAt: null,
          lastResolvedAt: null,
          windowSamples: []
        };
        this.states.set(rule.id, st);
      }

      if (!rule.enabled) {
        st.pendingSince = null;
        st.firing = false;
        st.notified = false;
        st.windowSamples = [];
        statuses.push({
          rule,
          state: 'disabled',
          currentValue: null,
          unit: meta.unit,
          pendingSince: null,
          lastTriggeredAt: st.lastTriggeredAt,
          lastResolvedAt: st.lastResolvedAt,
          statusDetail: 'Regra desativada.'
        });
        continue;
      }

      const reading = extractReading(rule, readings);
      if (reading === null) {
        st.pendingSince = null;
        st.windowSamples = [];
        statuses.push({
          rule,
          state: 'sensor-unavailable',
          currentValue: null,
          unit: meta.unit,
          pendingSince: null,
          lastTriggeredAt: st.lastTriggeredAt,
          lastResolvedAt: st.lastResolvedAt,
          statusDetail: 'Sensor ou fonte de medição indisponível no momento (alerta não disparado).'
        });
        continue;
      }

      const violated =
        meta.comparator === 'gte' ? reading >= rule.threshold : reading <= rule.threshold;

      if (violated) {
        if (st.pendingSince === null) {
          st.pendingSince = now;
          st.windowSamples = [reading];
        } else {
          st.windowSamples.push(reading);
          if (st.windowSamples.length > 120) st.windowSamples.shift();
        }

        const elapsedMs = now - st.pendingSince;
        const requiredMs = rule.minDurationSec * 1000;

        if (elapsedMs >= requiredMs) {
          const cooldownMs = rule.cooldownSec * 1000;
          const canNotify =
            st.lastTriggeredAt === null || now - st.lastTriggeredAt >= cooldownMs;

          st.firing = true;

          if (canNotify) {
            st.lastTriggeredAt = now;
            st.notified = true;
            const durationSec = Math.max(rule.minDurationSec, Math.round(elapsedMs / 1000));
            const stats = summarizeWindow(st.windowSamples, meta.unit);
            const opLabel = meta.comparator === 'gte' ? '>=' : '<=';
            const targetText = rule.target ? ` (${rule.target})` : '';

            events.push({
              id: `alert-${randomUUID()}`,
              ruleId: rule.id,
              ruleName: rule.name,
              metric: rule.metric,
              kind: 'triggered',
              ts: now,
              observedValue: round1(reading),
              threshold: rule.threshold,
              unit: meta.unit,
              durationSec,
              evidenceSummary: `${meta.label}${targetText} permaneceu ${opLabel} ${rule.threshold} ${meta.unit} por ${durationSec}s (atual: ${round1(reading)} ${meta.unit}; ${stats}).`
            });
          }

          statuses.push({
            rule,
            state: 'firing',
            currentValue: round1(reading),
            unit: meta.unit,
            pendingSince: st.pendingSince,
            lastTriggeredAt: st.lastTriggeredAt,
            lastResolvedAt: st.lastResolvedAt,
            statusDetail: `Condição persistente ativa há ${Math.round(elapsedMs / 1000)}s.`
          });
        } else {
          statuses.push({
            rule,
            state: 'pending',
            currentValue: round1(reading),
            unit: meta.unit,
            pendingSince: st.pendingSince,
            lastTriggeredAt: st.lastTriggeredAt,
            lastResolvedAt: st.lastResolvedAt,
            statusDetail: `Acima/abaixo do limite há ${Math.round(elapsedMs / 1000)}s de ${rule.minDurationSec}s (evitando pico isolado).`
          });
        }
      } else {
        const wasFiring = st.firing;
        const wasNotified = st.notified;
        const durationSec = st.pendingSince ? Math.round((now - st.pendingSince) / 1000) : 0;
        st.pendingSince = null;
        st.firing = false;
        st.windowSamples = [];

        st.notified = false;
        if (wasFiring) st.lastResolvedAt = now;
        if (wasFiring && wasNotified) {
          events.push({
            id: `alert-${randomUUID()}`,
            ruleId: rule.id,
            ruleName: rule.name,
            metric: rule.metric,
            kind: 'resolved',
            ts: now,
            observedValue: round1(reading),
            threshold: rule.threshold,
            unit: meta.unit,
            durationSec,
            evidenceSummary: `${meta.label} normalizou para ${round1(reading)} ${meta.unit} (limite configurado: ${rule.threshold} ${meta.unit}).`
          });
        }

        statuses.push({
          rule,
          state: 'ok',
          currentValue: round1(reading),
          unit: meta.unit,
          pendingSince: null,
          lastTriggeredAt: st.lastTriggeredAt,
          lastResolvedAt: st.lastResolvedAt,
          statusDetail: 'Dentro do limite configurado.'
        });
      }
    }

    return { statuses, events };
  }
}

export const DEFAULT_ALERT_RULES: ReadonlyArray<Omit<AlertRule, 'createdAt'>> = [
  {
    id: 'rule-default-ram',
    name: 'Uso elevado de memória RAM',
    metric: 'memory_pct',
    enabled: false,
    threshold: 88,
    minDurationSec: 30,
    cooldownSec: 600,
    target: null
  },
  {
    id: 'rule-default-disk',
    name: 'Pouco espaço livre em C:',
    metric: 'disk_free_gb',
    enabled: false,
    threshold: 15,
    minDurationSec: 60,
    cooldownSec: 3600,
    target: 'C:'
  },
  {
    id: 'rule-default-thermal',
    name: 'Temperatura ACPI elevada',
    metric: 'thermal_c',
    enabled: false,
    threshold: 85,
    minDurationSec: 20,
    cooldownSec: 600,
    target: null
  },
  {
    id: 'rule-default-failures',
    name: 'Repetição de falhas no Windows (24h)',
    metric: 'reliability_failures',
    enabled: false,
    threshold: 3,
    minDurationSec: 60,
    cooldownSec: 3600,
    target: null
  }
];

export class AlertsService {
  private readonly evaluator = new AlertEvaluator();
  private latestStatuses: AlertRuleStatus[] = [];
  private lastReliabilityCheckAt = 0;
  private cachedFailures24h: number | null = null;
  private cachedVolumesFreeGb: Record<string, number> = {};
  private lastVolumesCheckAt = 0;
  private sampleHandler: ((s: MonitorSample) => void) | null = null;

  constructor(
    private readonly db: CoreDatabase,
    private readonly settings: SettingsStore,
    private readonly monitor: SystemMonitor,
    private readonly hardware: HardwareCollector,
    private readonly reliability: ReliabilityService,
    private readonly onAlertEvent: (ev: AlertEventRecord, backgroundAllowed: boolean) => void,
    private readonly logger?: AppLogger
  ) {
    this.seedDefaultsIfEmpty();
  }

  private seedDefaultsIfEmpty(): void {
    try {
      if (this.db.isAvailable && this.db.listAlertRules().length === 0) {
        const now = Date.now();
        for (const r of DEFAULT_ALERT_RULES) {
          this.db.upsertAlertRule({ ...r, createdAt: now });
        }
      }
    } catch {
      // ignore
    }
  }

  start(): void {
    if (this.sampleHandler) return;
    this.sampleHandler = (sample) => {
      void this.onMonitorSample(sample);
    };
    this.monitor.on('sample', this.sampleHandler);
  }

  stop(): void {
    if (this.sampleHandler) {
      this.monitor.off('sample', this.sampleHandler);
      this.sampleHandler = null;
    }
  }

  private async onMonitorSample(sample: MonitorSample): Promise<void> {
    const rules = this.db.listAlertRules();
    const anyEnabled = rules.some((r) => r.enabled);
    const now = sample.t || Date.now();

    if (anyEnabled) {
      // Atualiza espaço livre via consulta leve (validade curta de 15 s)
      if (rules.some((r) => r.enabled && r.metric === 'disk_free_gb') && now - this.lastVolumesCheckAt > 15_000) {
        this.lastVolumesCheckAt = now;
        try {
          if (typeof this.hardware.getVolumesFreeSpace === 'function') {
            this.cachedVolumesFreeGb = await this.hardware.getVolumesFreeSpace(15_000);
          } else {
            const sys = await this.hardware.getSystemInfo(false);
            const map: Record<string, number> = {};
            for (const v of sys.volumes) {
              if (v.freeBytes !== null && Number.isFinite(v.freeBytes)) {
                map[v.letter.toUpperCase()] = Math.round((v.freeBytes / 1024 ** 3) * 10) / 10;
              }
            }
            this.cachedVolumesFreeGb = map;
          }
        } catch {
          // mantém leitura anterior
        }
      }

      // Atualiza contagem de falhas no máximo a cada 5 minutos
      if (
        rules.some((r) => r.enabled && r.metric === 'reliability_failures') &&
        now - this.lastReliabilityCheckAt > 300_000
      ) {
        this.lastReliabilityCheckAt = now;
        try {
          const rep = await this.reliability.query({ days: 1, page: 1, pageSize: 10 });
          // Se as fontes falharam / ficaram indisponíveis sem eventos, marca sensor indisponível (nunca "0" resolvendo alerta)
          const sources = Array.isArray(rep.sources) ? rep.sources : [];
          const failedAllSources = sources.length > 0 && sources.every((s) => s.status !== 'ok');
          const hasQueryFailure =
            failedAllSources ||
            (sources.some((s) => s.status === 'error' || s.status === 'unavailable' || s.status === 'access-denied') &&
              rep.totalEvents === 0);
          this.cachedFailures24h = hasQueryFailure ? null : rep.totalEvents;
        } catch {
          this.cachedFailures24h = null;
        }
      }
    }

    const memPct =
      sample.memory.totalBytes > 0
        ? (sample.memory.usedBytes / sample.memory.totalBytes) * 100
        : null;

    const readings: AlertReadings = {
      cpuPct: sample.cpu.usagePct,
      memoryPct: memPct,
      thermalC: sample.thermalZoneC,
      volumesFreeGb: this.cachedVolumesFreeGb,
      reliabilityFailures24h: this.cachedFailures24h
    };

    const { statuses, events } = this.evaluator.evaluate(rules, readings, now);
    this.latestStatuses = statuses;

    const bgAllowed = this.settings.get().backgroundAlertsEnabled;
    for (const ev of events) {
      this.db.insertAlertEvent(ev);
      this.logger?.info('alerts', `${ev.kind === 'triggered' ? 'Alerta disparado' : 'Alerta recuperado'}: ${ev.ruleName}`, {
        value: ev.observedValue,
        threshold: ev.threshold
      });
      this.onAlertEvent(ev, bgAllowed);
    }
  }

  getSnapshot(): AlertsSnapshot {
    const rules = this.db.listAlertRules();
    const statusMap = new Map(this.latestStatuses.map((s) => [s.rule.id, s]));
    const statuses: AlertRuleStatus[] = rules.map((rule) => {
      const existing = statusMap.get(rule.id);
      if (existing) return { ...existing, rule };
      return {
        rule,
        state: rule.enabled ? 'ok' : 'disabled',
        currentValue: null,
        unit: METRIC_META[rule.metric].unit,
        pendingSince: null,
        lastTriggeredAt: null,
        lastResolvedAt: null,
        statusDetail: rule.enabled ? 'Aguardando próxima amostra…' : 'Regra desativada.'
      };
    });

    return {
      backgroundAlertsEnabled: this.settings.get().backgroundAlertsEnabled,
      statuses,
      events: this.db.listAlertEvents(100)
    };
  }

  saveRule(input: AlertRuleInput): AlertRule {
    const existing = input.id
      ? this.db.listAlertRules().find((r) => r.id === input.id)
      : undefined;

    const rule: AlertRule = {
      id: existing?.id ?? `rule-${randomUUID()}`,
      name: input.name.trim(),
      metric: input.metric,
      enabled: input.enabled,
      threshold: input.threshold,
      minDurationSec: input.minDurationSec,
      cooldownSec: input.cooldownSec,
      target: input.target ? input.target.trim().toUpperCase() : null,
      createdAt: existing?.createdAt ?? Date.now()
    };

    this.db.upsertAlertRule(rule);
    this.evaluator.resetRule(rule.id);
    this.logger?.info('alerts', `Regra salva: ${rule.name} (${rule.id})`);
    return rule;
  }

  toggleRule(id: string, enabled: boolean): AlertRule {
    const existing = this.db.listAlertRules().find((r) => r.id === id);
    if (!existing) throw new Error('Regra de alerta não encontrada.');
    const updated: AlertRule = { ...existing, enabled };
    this.db.upsertAlertRule(updated);
    this.evaluator.resetRule(id);
    return updated;
  }

  deleteRule(id: string): boolean {
    this.evaluator.resetRule(id);
    return this.db.deleteAlertRule(id);
  }

  clearEvents(): void {
    this.db.clearAlertEvents();
  }
}

function extractReading(rule: AlertRule, readings: AlertReadings): number | null {
  switch (rule.metric) {
    case 'memory_pct':
      return readings.memoryPct;
    case 'cpu_pct':
      return readings.cpuPct;
    case 'thermal_c':
      return readings.thermalC;
    case 'reliability_failures':
      return readings.reliabilityFailures24h;
    case 'disk_free_gb': {
      const entries = Object.entries(readings.volumesFreeGb);
      if (entries.length === 0) return null;
      if (rule.target) {
        const val = readings.volumesFreeGb[rule.target.toUpperCase()];
        return val !== undefined ? val : null;
      }
      // Sem alvo específico: usa o menor espaço livre entre os volumes
      return Math.min(...entries.map(([, v]) => v));
    }
  }
}

function summarizeWindow(samples: readonly number[], unit: string): string {
  if (samples.length === 0) return 'sem amostras';
  const min = Math.min(...samples);
  const max = Math.max(...samples);
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
  return `${samples.length} medição(ões) — mín ${round1(min)} / média ${round1(avg)} / máx ${round1(max)} ${unit}`;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
