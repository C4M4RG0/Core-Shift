import type { AlertEventRecord, AlertMetricKind, AlertRule } from '@shared/types/alerts';
import type { BatteryTrendPoint } from '@shared/types/battery-sleep';
import type {
  InventoryCaptureRecord,
  InventoryCaptureSummary,
  InventorySnapshotData
} from '@shared/types/inventory';
import type { SqliteDatabase } from '../migrations';

export function insertInventoryCapture(db: SqliteDatabase | null, record: InventoryCaptureRecord): void {
  if (!db) {
    throw new Error('Banco de dados SQLite indisponível para salvar captura de inventário.');
  }
  db.prepare(
    `INSERT INTO inventory_captures (
      id, captured_at, label, trigger, os_label,
      volume_count, display_count, gpu_count, disk_count,
      power_plan_name, partial_read, warning_count, payload_json, sha256
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    record.id,
    record.capturedAt,
    record.label.slice(0, 160),
    record.trigger,
    record.osLabel.slice(0, 200),
    record.volumeCount,
    record.displayCount,
    record.gpuCount,
    record.diskCount,
    record.powerPlanName,
    record.partialRead ? 1 : 0,
    record.warningCount,
    JSON.stringify(record.data),
    record.sha256
  );
}

export function listInventoryCaptures(db: SqliteDatabase | null, limit = 50): InventoryCaptureSummary[] {
  if (!db) return [];
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 200);
  const rows = db
    .prepare(
      `SELECT id, captured_at, label, trigger, os_label,
              volume_count, display_count, gpu_count, disk_count,
              power_plan_name, partial_read, warning_count
       FROM inventory_captures
       ORDER BY captured_at DESC
       LIMIT ?`
    )
    .all(safeLimit) as Array<{
    id: string;
    captured_at: number;
    label: string;
    trigger: 'manual';
    os_label: string;
    volume_count: number;
    display_count: number;
    gpu_count: number;
    disk_count: number;
    power_plan_name: string | null;
    partial_read: number;
    warning_count: number;
  }>;

  return rows.map((r) => ({
    id: r.id,
    capturedAt: r.captured_at,
    label: r.label,
    trigger: r.trigger,
    osLabel: r.os_label,
    volumeCount: r.volume_count,
    displayCount: r.display_count,
    gpuCount: r.gpu_count,
    diskCount: r.disk_count,
    powerPlanName: r.power_plan_name,
    partialRead: Boolean(r.partial_read),
    warningCount: r.warning_count
  }));
}

export function getInventoryCapture(db: SqliteDatabase | null, id: string): InventoryCaptureRecord | null {
  if (!db) return null;
  const row = db
    .prepare(
      `SELECT id, captured_at, label, trigger, os_label,
              volume_count, display_count, gpu_count, disk_count,
              power_plan_name, partial_read, warning_count, payload_json, sha256
       FROM inventory_captures
       WHERE id = ?`
    )
    .get(id) as
    | {
        id: string;
        captured_at: number;
        label: string;
        trigger: 'manual';
        os_label: string;
        volume_count: number;
        display_count: number;
        gpu_count: number;
        disk_count: number;
        power_plan_name: string | null;
        partial_read: number;
        warning_count: number;
        payload_json: string;
        sha256: string;
      }
    | undefined;

  if (!row) return null;
  try {
    const data = JSON.parse(row.payload_json) as InventorySnapshotData;
    return {
      id: row.id,
      capturedAt: row.captured_at,
      label: row.label,
      trigger: row.trigger,
      osLabel: row.os_label,
      volumeCount: row.volume_count,
      displayCount: row.display_count,
      gpuCount: row.gpu_count,
      diskCount: row.disk_count,
      powerPlanName: row.power_plan_name,
      partialRead: Boolean(row.partial_read),
      warningCount: row.warning_count,
      data,
      sha256: row.sha256
    };
  } catch {
    return null;
  }
}

export function deleteInventoryCapture(db: SqliteDatabase | null, id: string): boolean {
  if (!db) return false;
  const existing = db.prepare('SELECT id FROM inventory_captures WHERE id = ?').get(id);
  if (!existing) return false;
  db.prepare('DELETE FROM inventory_captures WHERE id = ?').run(id);
  return true;
}

export function insertBatterySample(db: SqliteDatabase | null, point: BatteryTrendPoint): void {
  if (!db) return;
  try {
    db.prepare(
      `INSERT INTO battery_samples (ts, battery_id, design_mwh, full_charge_mwh, cycle_count, health_pct)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      point.ts,
      point.batteryId,
      point.designCapacityMWh,
      point.fullChargeCapacityMWh,
      point.cycleCount,
      point.healthPct
    );
    db.exec('DELETE FROM battery_samples WHERE id NOT IN (SELECT id FROM battery_samples ORDER BY id DESC LIMIT 365)');
  } catch {
    // ignore
  }
}

export function listBatterySamples(db: SqliteDatabase | null, limit = 90): BatteryTrendPoint[] {
  if (!db) return [];
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 365);
  const rows = db
    .prepare(
      `SELECT ts, battery_id, design_mwh, full_charge_mwh, cycle_count, health_pct
       FROM battery_samples
       ORDER BY ts ASC
       LIMIT ?`
    )
    .all(safeLimit) as Array<{
    ts: number;
    battery_id: string | null;
    design_mwh: number | null;
    full_charge_mwh: number | null;
    cycle_count: number | null;
    health_pct: number | null;
  }>;

  return rows.map((r) => ({
    ts: r.ts,
    batteryId: r.battery_id,
    designCapacityMWh: r.design_mwh,
    fullChargeCapacityMWh: r.full_charge_mwh,
    cycleCount: r.cycle_count,
    healthPct: r.health_pct
  }));
}

export function listAlertRules(db: SqliteDatabase | null): AlertRule[] {
  if (!db) return [];
  const rows = db
    .prepare(
      `SELECT id, name, metric, enabled, threshold, min_duration_sec, cooldown_sec, target, created_at
       FROM alert_rules
       ORDER BY created_at ASC`
    )
    .all() as Array<{
    id: string;
    name: string;
    metric: AlertMetricKind;
    enabled: number;
    threshold: number;
    min_duration_sec: number;
    cooldown_sec: number;
    target: string | null;
    created_at: number;
  }>;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    metric: r.metric,
    enabled: Boolean(r.enabled),
    threshold: r.threshold,
    minDurationSec: r.min_duration_sec,
    cooldownSec: r.cooldown_sec,
    target: r.target,
    createdAt: r.created_at
  }));
}

export function upsertAlertRule(db: SqliteDatabase | null, rule: AlertRule): void {
  if (!db) throw new Error('Banco SQLite indisponível.');
  db.prepare(
    `INSERT OR REPLACE INTO alert_rules (
      id, name, metric, enabled, threshold, min_duration_sec, cooldown_sec, target, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    rule.id,
    rule.name.slice(0, 120),
    rule.metric,
    rule.enabled ? 1 : 0,
    rule.threshold,
    rule.minDurationSec,
    rule.cooldownSec,
    rule.target,
    rule.createdAt
  );
}

export function deleteAlertRule(db: SqliteDatabase | null, id: string): boolean {
  if (!db) return false;
  const exists = db.prepare('SELECT id FROM alert_rules WHERE id = ?').get(id);
  if (!exists) return false;
  db.prepare('DELETE FROM alert_rules WHERE id = ?').run(id);
  return true;
}

export function insertAlertEvent(db: SqliteDatabase | null, event: AlertEventRecord): void {
  if (!db) return;
  try {
    db.prepare(
      `INSERT INTO alert_events (
        id, rule_id, rule_name, metric, kind, ts, observed_value, threshold, unit, duration_sec, evidence_summary
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      event.id,
      event.ruleId,
      event.ruleName.slice(0, 120),
      event.metric,
      event.kind,
      event.ts,
      event.observedValue,
      event.threshold,
      event.unit,
      event.durationSec,
      event.evidenceSummary.slice(0, 1024)
    );
    db.exec('DELETE FROM alert_events WHERE id NOT IN (SELECT id FROM alert_events ORDER BY ts DESC LIMIT 500)');
  } catch {
    // ignore
  }
}

export function listAlertEvents(db: SqliteDatabase | null, limit = 100): AlertEventRecord[] {
  if (!db) return [];
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 500);
  const rows = db
    .prepare(
      `SELECT id, rule_id, rule_name, metric, kind, ts, observed_value, threshold, unit, duration_sec, evidence_summary
       FROM alert_events
       ORDER BY ts DESC
       LIMIT ?`
    )
    .all(safeLimit) as Array<{
    id: string;
    rule_id: string;
    rule_name: string;
    metric: AlertMetricKind;
    kind: 'triggered' | 'resolved';
    ts: number;
    observed_value: number;
    threshold: number;
    unit: string;
    duration_sec: number;
    evidence_summary: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    ruleId: r.rule_id,
    ruleName: r.rule_name,
    metric: r.metric,
    kind: r.kind,
    ts: r.ts,
    observedValue: r.observed_value,
    threshold: r.threshold,
    unit: r.unit,
    durationSec: r.duration_sec,
    evidenceSummary: r.evidence_summary
  }));
}

export function clearAlertEvents(db: SqliteDatabase | null): void {
  if (!db) return;
  try {
    db.exec('DELETE FROM alert_events');
  } catch {
    // ignore
  }
}
