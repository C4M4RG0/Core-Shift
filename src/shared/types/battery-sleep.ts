import type { SourceAccessStatus } from './reliability';
import type { PowerPlanInfo } from './system';

/**
 * Tipos do Histórico de Bateria e Suspensão (somente leitura).
 * Trata separadamente: desktop sem bateria, dados ausentes, zero inválido e troca de bateria.
 */

export type BatteryStatusKind =
  | 'ok'
  | 'desktop-no-battery'
  | 'no-battery'
  | 'invalid-zero'
  | 'missing-readings'
  | 'access-denied'
  | 'unavailable';

export interface BatteryHealthMetrics {
  status: BatteryStatusKind;
  statusReason: string;
  batteryId: string | null;
  name: string | null;
  manufacturer: string | null;
  serialNumber: string | null;
  chemistry: string | null;
  /** Em mWh; null quando ausente ou zero inválido. */
  designCapacityMWh: number | null;
  /** Em mWh; null quando ausente ou zero inválido. */
  fullChargeCapacityMWh: number | null;
  /** Calculado SOMENTE quando designCapacityMWh > 0 e fullChargeCapacityMWh > 0. */
  healthPct: number | null;
  /** Percentual de desgaste (0–100); null quando não há leituras válidas suficientes. */
  wearPct: number | null;
  cycleCount: number | null;
  chargePct: number | null;
  acOnline: boolean | null;
  batteryReplacedDetected: boolean;
  batteryReplacedNote: string | null;
  source: string;
}

export interface BatteryTrendPoint {
  ts: number;
  batteryId: string | null;
  designCapacityMWh: number | null;
  fullChargeCapacityMWh: number | null;
  cycleCount: number | null;
  healthPct: number | null;
}

export type SleepEventKind = 'sleep' | 'resume' | 'modern-standby-enter' | 'modern-standby-exit';

export interface SleepEvent {
  uid: string;
  ts: number;
  timeCreated: string;
  kind: SleepEventKind;
  source: string;
  eventId: number;
  wakeSource: string | null;
  summary: string;
}

export interface SleepSession {
  id: string;
  mode: 's3' | 'modern-standby';
  sleepTime: string;
  resumeTime: string;
  durationMinutes: number;
  wakeSource: string | null;
  /** Só preenchido quando houver leituras suficientes de consumo durante a suspensão. */
  drainNote: string | null;
  source: string;
}

export interface BatterySleepSourceStatus {
  name: string;
  status: SourceAccessStatus;
  detail: string | null;
}

export interface BatterySleepReport {
  collectedAt: number;
  days: number;
  windowStart: string;
  windowEnd: string;
  isDesktop: boolean;
  powerPlan: PowerPlanInfo;
  battery: BatteryHealthMetrics;
  trend: BatteryTrendPoint[];
  sleepEvents: SleepEvent[];
  sleepSessions: SleepSession[];
  sources: BatterySleepSourceStatus[];
}
