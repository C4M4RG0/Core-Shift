/**
 * Tipos do sistema de Alertas Locais Configuráveis.
 * Evita disparos por picos isolados (minDurationSec + cooldownSec) e
 * trata sensores indisponíveis separadamente de condições normais/críticas.
 */

export type AlertMetricKind =
  | 'memory_pct'
  | 'cpu_pct'
  | 'disk_free_gb'
  | 'thermal_c'
  | 'reliability_failures';

export type AlertRuntimeState =
  | 'ok'
  | 'pending'
  | 'firing'
  | 'sensor-unavailable'
  | 'disabled';

export interface AlertRule {
  id: string;
  name: string;
  metric: AlertMetricKind;
  enabled: boolean;
  /** Limite numérico (%, GB livre, °C ou contagem de falhas em 24h). */
  threshold: number;
  /** Duração mínima contínua em segundos antes de disparar (evita pico isolado). */
  minDurationSec: number;
  /** Intervalo mínimo em segundos entre notificações repetidas. */
  cooldownSec: number;
  /** Alvo opcional (ex.: 'C:' para espaço livre em disco). */
  target: string | null;
  createdAt: number;
}

export interface AlertRuleInput {
  id?: string;
  name: string;
  metric: AlertMetricKind;
  enabled: boolean;
  threshold: number;
  minDurationSec: number;
  cooldownSec: number;
  target?: string | null;
}

export interface AlertRuleStatus {
  rule: AlertRule;
  state: AlertRuntimeState;
  currentValue: number | null;
  unit: string;
  pendingSince: number | null;
  lastTriggeredAt: number | null;
  lastResolvedAt: number | null;
  statusDetail: string;
}

export interface AlertEventRecord {
  id: string;
  ruleId: string;
  ruleName: string;
  metric: AlertMetricKind;
  kind: 'triggered' | 'resolved';
  ts: number;
  observedValue: number;
  threshold: number;
  unit: string;
  durationSec: number;
  /** Explicação clara do motivo e das medições que sustentam o alerta. */
  evidenceSummary: string;
}

export interface AlertsSnapshot {
  backgroundAlertsEnabled: boolean;
  statuses: AlertRuleStatus[];
  events: AlertEventRecord[];
}
