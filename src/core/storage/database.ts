import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { LogEntry, LogLevel, OperationRecord } from '@shared/types/app';
import type {
  InventoryCaptureRecord,
  InventoryCaptureSummary,
  InventorySnapshotData
} from '@shared/types/inventory';
import type { BatteryTrendPoint } from '@shared/types/battery-sleep';
import type { AlertEventRecord, AlertMetricKind, AlertRule } from '@shared/types/alerts';
import type { BackupSnapshotPayload } from '@shared/types/backup';
import type { GamePlatform, GameProfile, GpuPreferenceMode } from '@shared/types/gaming';
import type { BenchmarkRunRecord } from '@shared/types/v050';
import type { PendingGpuUpdateRecord } from '@shared/types/gpu-drivers';
import type {
  IgnoredDriverVersionRecord,
  PendingDriverRebootRecord
} from '@shared/types/drivers-center';

interface SqliteStatement {
  run(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

interface Migration {
  version: number;
  name: string;
  up(db: SqliteDatabase): void;
}

const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'base_logs_operations_snapshots',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ts INTEGER NOT NULL,
          level TEXT NOT NULL,
          scope TEXT NOT NULL,
          message TEXT NOT NULL,
          data TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_logs_ts ON logs(ts DESC);

        CREATE TABLE IF NOT EXISTS operations (
          id TEXT PRIMARY KEY,
          ts INTEGER NOT NULL,
          kind TEXT NOT NULL,
          optimization_ids TEXT NOT NULL,
          summary TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_operations_ts ON operations(ts DESC);

        -- Tabela reservada para snapshots de reversao do motor de otimizacao (v0.2.0)
        CREATE TABLE IF NOT EXISTS snapshots (
          id TEXT PRIMARY KEY,
          created_at INTEGER NOT NULL,
          label TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          sha256 TEXT NOT NULL
        );
      `);
    }
  },
  {
    version: 2,
    name: 'inventory_captures_table',
    up(db) {
      db.exec(`
        -- Capturas de inventario do PC para deteccao de mudancas externas.
        -- Intencionalmente separada da tabela snapshots de reversao.
        CREATE TABLE IF NOT EXISTS inventory_captures (
          id TEXT PRIMARY KEY,
          captured_at INTEGER NOT NULL,
          label TEXT NOT NULL,
          trigger TEXT NOT NULL DEFAULT 'manual',
          os_label TEXT NOT NULL,
          volume_count INTEGER NOT NULL,
          display_count INTEGER NOT NULL,
          gpu_count INTEGER NOT NULL,
          disk_count INTEGER NOT NULL,
          power_plan_name TEXT,
          partial_read INTEGER NOT NULL DEFAULT 0,
          warning_count INTEGER NOT NULL DEFAULT 0,
          payload_json TEXT NOT NULL,
          sha256 TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_inventory_captured_at ON inventory_captures(captured_at DESC);
      `);
    }
  },
  {
    version: 3,
    name: 'battery_samples_table',
    up(db) {
      db.exec(`
        -- Historico de leituras de bateria para tendencias de desgaste e deteccao de troca.
        CREATE TABLE IF NOT EXISTS battery_samples (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ts INTEGER NOT NULL,
          battery_id TEXT,
          design_mwh REAL,
          full_charge_mwh REAL,
          cycle_count INTEGER,
          health_pct REAL
        );
        CREATE INDEX IF NOT EXISTS idx_battery_samples_ts ON battery_samples(ts DESC);
      `);
    }
  },
  {
    version: 4,
    name: 'local_alerts_tables',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS alert_rules (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          metric TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 0,
          threshold REAL NOT NULL,
          min_duration_sec INTEGER NOT NULL,
          cooldown_sec INTEGER NOT NULL,
          target TEXT,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS alert_events (
          id TEXT PRIMARY KEY,
          rule_id TEXT NOT NULL,
          rule_name TEXT NOT NULL,
          metric TEXT NOT NULL,
          kind TEXT NOT NULL,
          ts INTEGER NOT NULL,
          observed_value REAL NOT NULL,
          threshold REAL NOT NULL,
          unit TEXT NOT NULL,
          duration_sec INTEGER NOT NULL,
          evidence_summary TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_alert_events_ts ON alert_events(ts DESC);
      `);
    }
  },
  {
    version: 5,
    name: 'game_profiles_table',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS game_profiles (
          game_id TEXT PRIMARY KEY,
          game_name TEXT NOT NULL,
          platform TEXT NOT NULL,
          executable_path TEXT,
          gpu_preference TEXT NOT NULL DEFAULT 'default',
          preferred_power_plan_guid TEXT,
          notes TEXT,
          updated_at INTEGER NOT NULL
        );
      `);
    }
  },
  {
    version: 6,
    name: 'benchmark_runs',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS benchmark_runs (
          id TEXT PRIMARY KEY,
          created_at INTEGER NOT NULL,
          kind TEXT NOT NULL,
          label TEXT NOT NULL,
          cpu_model TEXT,
          payload_json TEXT NOT NULL,
          total_duration_ms INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_benchmark_runs_created_at ON benchmark_runs(created_at DESC);
      `);
    }
  },
  {
    version: 7,
    name: 'gpu_driver_pending',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS gpu_driver_pending (
          id TEXT PRIMARY KEY,
          gpu_id TEXT NOT NULL,
          gpu_name TEXT NOT NULL,
          vendor TEXT NOT NULL,
          expected_driver_version TEXT,
          expected_app_name TEXT,
          previous_driver_version TEXT,
          created_at INTEGER NOT NULL,
          status TEXT NOT NULL,
          resolved_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_gpu_driver_pending_status ON gpu_driver_pending(status, created_at DESC);
      `);
    }
  },
  {
    version: 8,
    name: 'drivers_center_tables',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS driver_ignored_versions (
          device_instance_id TEXT NOT NULL,
          offer_id TEXT NOT NULL,
          version TEXT NOT NULL,
          ignored_at INTEGER NOT NULL,
          PRIMARY KEY (device_instance_id, offer_id, version)
        );

        CREATE TABLE IF NOT EXISTS driver_pending_reboot (
          id TEXT PRIMARY KEY,
          device_instance_id TEXT NOT NULL,
          device_name TEXT NOT NULL,
          offer_id TEXT NOT NULL,
          expected_version TEXT,
          previous_version TEXT,
          previous_inf TEXT,
          created_at INTEGER NOT NULL,
          status TEXT NOT NULL,
          resolved_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_driver_pending_reboot_status ON driver_pending_reboot(status, created_at DESC);
      `);
    }
  },
  {
    version: 9,
    name: 'deep_clean_quarantine',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS deep_clean_quarantine (
          id TEXT PRIMARY KEY,
          plan_id TEXT NOT NULL,
          rule_id TEXT NOT NULL,
          original_path TEXT NOT NULL,
          quarantine_path TEXT NOT NULL,
          file_name TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          sha256 TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          restored_at INTEGER,
          purged_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_dc_quarantine_active ON deep_clean_quarantine(restored_at, purged_at, created_at DESC);
      `);
    }
  }
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;

/**
 * Camada SQLite usando `node:sqlite` (embutido no Node.js 24 / Electron 45)
 * com migrações versionadas idempotentes.
 */
export class CoreDatabase {
  private db: SqliteDatabase | null = null;
  private initError: string | null = null;
  private currentSchemaVersion = 0;

  constructor(public readonly filePath: string) {
    this.open();
  }

  private open(): void {
    try {
      if (this.filePath !== ':memory:') {
        mkdirSync(dirname(this.filePath), { recursive: true });
      }
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const sqlite = require('node:sqlite') as { DatabaseSync: new (path: string) => SqliteDatabase };
      const db = new sqlite.DatabaseSync(this.filePath);
      db.exec('PRAGMA journal_mode = WAL;');
      db.exec('PRAGMA synchronous = NORMAL;');
      db.exec('PRAGMA foreign_keys = ON;');

      this.runMigrations(db);
      this.db = db;
    } catch (err) {
      this.initError = err instanceof Error ? err.message : String(err);
      this.db = null;
    }
  }

  private runMigrations(db: SqliteDatabase): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      );
    `);

    const appliedRows = db
      .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
      .all() as Array<{ version: number }>;
    const applied = new Set(appliedRows.map((r) => r.version));

    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      db.exec('BEGIN');
      try {
        migration.up(db);
        db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
          migration.version,
          migration.name,
          Date.now()
        );
        db.exec('COMMIT');
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
        throw err;
      }
    }

    const row = db.prepare('SELECT MAX(version) as v FROM schema_migrations').get() as { v: number | null } | undefined;
    this.currentSchemaVersion = row?.v ?? 0;
  }

  get isAvailable(): boolean {
    return this.db !== null;
  }

  get error(): string | null {
    return this.initError;
  }

  get schemaVersion(): number {
    return this.currentSchemaVersion;
  }

  insertLog(level: LogLevel, scope: string, message: string, data?: unknown): void {
    if (!this.db) return;
    try {
      const serialized = data === undefined ? null : JSON.stringify(data).slice(0, 8192);
      this.db
        .prepare('INSERT INTO logs (ts, level, scope, message, data) VALUES (?, ?, ?, ?, ?)')
        .run(Date.now(), level, scope.slice(0, 64), message.slice(0, 2048), serialized);
      this.db.exec('DELETE FROM logs WHERE id NOT IN (SELECT id FROM logs ORDER BY id DESC LIMIT 5000)');
    } catch {
      // Nunca derrubar o app por falha de log.
    }
  }

  listLogs(limit = 200, level?: LogLevel): LogEntry[] {
    if (!this.db) return [];
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 1000);
    const rows = level
      ? this.db
          .prepare('SELECT id, ts, level, scope, message, data FROM logs WHERE level = ? ORDER BY id DESC LIMIT ?')
          .all(level, safeLimit)
      : this.db.prepare('SELECT id, ts, level, scope, message, data FROM logs ORDER BY id DESC LIMIT ?').all(safeLimit);

    return rows as LogEntry[];
  }

  recordOperation(record: OperationRecord): void {
    if (!this.db) return;
    try {
      this.db
        .prepare('INSERT OR REPLACE INTO operations (id, ts, kind, optimization_ids, summary) VALUES (?, ?, ?, ?, ?)')
        .run(record.id, record.ts, record.kind, JSON.stringify(record.optimizationIds), record.summary.slice(0, 2048));
    } catch {
      // Ignora erro de persistência secundária.
    }
  }

  listOperations(limit = 100): OperationRecord[] {
    if (!this.db) return [];
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 500);
    const rows = this.db
      .prepare('SELECT id, ts, kind, optimization_ids, summary FROM operations ORDER BY ts DESC LIMIT ?')
      .all(safeLimit) as Array<{
      id: string;
      ts: number;
      kind: OperationRecord['kind'];
      optimization_ids: string;
      summary: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      ts: r.ts,
      kind: r.kind,
      optimizationIds: safeParseIds(r.optimization_ids),
      summary: r.summary
    }));
  }

  listOperationsInRange(fromTs: number, toTs: number): OperationRecord[] {
    if (!this.db) return [];
    const rows = this.db
      .prepare('SELECT id, ts, kind, optimization_ids, summary FROM operations WHERE ts >= ? AND ts <= ? ORDER BY ts ASC')
      .all(fromTs, toTs) as Array<{
      id: string;
      ts: number;
      kind: OperationRecord['kind'];
      optimization_ids: string;
      summary: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      ts: r.ts,
      kind: r.kind,
      optimizationIds: safeParseIds(r.optimization_ids),
      summary: r.summary
    }));
  }

  // ---------------- Capturas de Inventário (v2) ----------------

  insertInventoryCapture(record: InventoryCaptureRecord): void {
    if (!this.db) {
      throw new Error('Banco de dados SQLite indisponível para salvar captura de inventário.');
    }
    this.db
      .prepare(
        `INSERT INTO inventory_captures (
          id, captured_at, label, trigger, os_label,
          volume_count, display_count, gpu_count, disk_count,
          power_plan_name, partial_read, warning_count, payload_json, sha256
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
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

  listInventoryCaptures(limit = 50): InventoryCaptureSummary[] {
    if (!this.db) return [];
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 200);
    const rows = this.db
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

  getInventoryCapture(id: string): InventoryCaptureRecord | null {
    if (!this.db) return null;
    const row = this.db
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

  deleteInventoryCapture(id: string): boolean {
    if (!this.db) return false;
    const existing = this.db.prepare('SELECT id FROM inventory_captures WHERE id = ?').get(id);
    if (!existing) return false;
    this.db.prepare('DELETE FROM inventory_captures WHERE id = ?').run(id);
    return true;
  }

  // ---------------- Amostras de Bateria (v3) ----------------

  insertBatterySample(point: BatteryTrendPoint): void {
    if (!this.db) return;
    try {
      this.db
        .prepare(
          `INSERT INTO battery_samples (ts, battery_id, design_mwh, full_charge_mwh, cycle_count, health_pct)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          point.ts,
          point.batteryId,
          point.designCapacityMWh,
          point.fullChargeCapacityMWh,
          point.cycleCount,
          point.healthPct
        );
      this.db.exec('DELETE FROM battery_samples WHERE id NOT IN (SELECT id FROM battery_samples ORDER BY id DESC LIMIT 365)');
    } catch {
      // ignore
    }
  }

  listBatterySamples(limit = 90): BatteryTrendPoint[] {
    if (!this.db) return [];
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 365);
    const rows = this.db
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

  // ---------------- Alertas Locais (v4) ----------------

  listAlertRules(): AlertRule[] {
    if (!this.db) return [];
    const rows = this.db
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

  upsertAlertRule(rule: AlertRule): void {
    if (!this.db) throw new Error('Banco SQLite indisponível.');
    this.db
      .prepare(
        `INSERT OR REPLACE INTO alert_rules (
          id, name, metric, enabled, threshold, min_duration_sec, cooldown_sec, target, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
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

  deleteAlertRule(id: string): boolean {
    if (!this.db) return false;
    const exists = this.db.prepare('SELECT id FROM alert_rules WHERE id = ?').get(id);
    if (!exists) return false;
    this.db.prepare('DELETE FROM alert_rules WHERE id = ?').run(id);
    return true;
  }

  insertAlertEvent(event: AlertEventRecord): void {
    if (!this.db) return;
    try {
      this.db
        .prepare(
          `INSERT INTO alert_events (
            id, rule_id, rule_name, metric, kind, ts, observed_value, threshold, unit, duration_sec, evidence_summary
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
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
      this.db.exec('DELETE FROM alert_events WHERE id NOT IN (SELECT id FROM alert_events ORDER BY ts DESC LIMIT 500)');
    } catch {
      // ignore
    }
  }

  listAlertEvents(limit = 100): AlertEventRecord[] {
    if (!this.db) return [];
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 500);
    const rows = this.db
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

  clearAlertEvents(): void {
    if (!this.db) return;
    try {
      this.db.exec('DELETE FROM alert_events');
    } catch {
      // ignore
    }
  }

  // ---------------- Snapshots de Backup e Restauração (v0.2.0) ----------------

  insertSnapshot(id: string, createdAt: number, label: string, payload: BackupSnapshotPayload, sha256: string): void {
    if (!this.db) throw new Error('Banco SQLite indisponível para salvar snapshot.');
    this.db
      .prepare('INSERT INTO snapshots (id, created_at, label, payload_json, sha256) VALUES (?, ?, ?, ?, ?)')
      .run(id, createdAt, label.slice(0, 180), JSON.stringify(payload), sha256);
  }

  updateSnapshotPayload(id: string, payload: BackupSnapshotPayload, sha256: string): void {
    if (!this.db) throw new Error('Banco SQLite indisponível.');
    this.db
      .prepare('UPDATE snapshots SET payload_json = ?, sha256 = ? WHERE id = ?')
      .run(JSON.stringify(payload), sha256, id);
  }

  listSnapshotsRaw(limit = 100): Array<{
    id: string;
    created_at: number;
    label: string;
    payload_json: string;
    sha256: string;
  }> {
    if (!this.db) return [];
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 200);
    return this.db
      .prepare('SELECT id, created_at, label, payload_json, sha256 FROM snapshots ORDER BY created_at DESC LIMIT ?')
      .all(safeLimit) as Array<{
      id: string;
      created_at: number;
      label: string;
      payload_json: string;
      sha256: string;
    }>;
  }

  getSnapshotRaw(id: string): {
    id: string;
    created_at: number;
    label: string;
    payload_json: string;
    sha256: string;
  } | null {
    if (!this.db) return null;
    const row = this.db
      .prepare('SELECT id, created_at, label, payload_json, sha256 FROM snapshots WHERE id = ?')
      .get(id) as
      | { id: string; created_at: number; label: string; payload_json: string; sha256: string }
      | undefined;
    return row ?? null;
  }

  deleteSnapshot(id: string): boolean {
    if (!this.db) return false;
    const exists = this.db.prepare('SELECT id FROM snapshots WHERE id = ?').get(id);
    if (!exists) return false;
    this.db.prepare('DELETE FROM snapshots WHERE id = ?').run(id);
    return true;
  }

  // ---------------- Perfis de Jogos (v5) ----------------

  listGameProfiles(): GameProfile[] {
    if (!this.db) return [];
    const rows = this.db
      .prepare(
        `SELECT game_id, game_name, platform, executable_path, gpu_preference, preferred_power_plan_guid, notes, updated_at
         FROM game_profiles ORDER BY updated_at DESC`
      )
      .all() as Array<{
      game_id: string;
      game_name: string;
      platform: GamePlatform;
      executable_path: string | null;
      gpu_preference: GpuPreferenceMode;
      preferred_power_plan_guid: string | null;
      notes: string | null;
      updated_at: number;
    }>;

    return rows.map((r) => ({
      gameId: r.game_id,
      gameName: r.game_name,
      platform: r.platform,
      executablePath: r.executable_path,
      gpuPreference: r.gpu_preference,
      preferredPowerPlanGuid: r.preferred_power_plan_guid,
      notes: r.notes,
      updatedAt: r.updated_at
    }));
  }

  upsertGameProfile(profile: GameProfile): void {
    if (!this.db) throw new Error('Banco SQLite indisponível.');
    this.db
      .prepare(
        `INSERT OR REPLACE INTO game_profiles (
          game_id, game_name, platform, executable_path, gpu_preference, preferred_power_plan_guid, notes, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        profile.gameId,
        profile.gameName.slice(0, 160),
        profile.platform,
        profile.executablePath,
        profile.gpuPreference,
        profile.preferredPowerPlanGuid,
        profile.notes ? profile.notes.slice(0, 500) : null,
        profile.updatedAt
      );
  }

  deleteGameProfile(gameId: string): boolean {
    if (!this.db) return false;
    const exists = this.db.prepare('SELECT game_id FROM game_profiles WHERE game_id = ?').get(gameId);
    if (!exists) return false;
    this.db.prepare('DELETE FROM game_profiles WHERE game_id = ?').run(gameId);
    return true;
  }

  // ---------------- Benchmarks (v6) ----------------

  listBenchmarkRuns(limit = 50): BenchmarkRunRecord[] {
    if (!this.db) return [];
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const rows = this.db
      .prepare(
        `SELECT id, created_at, kind, label, cpu_model, payload_json, total_duration_ms
         FROM benchmark_runs
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(safeLimit) as Array<{
      id: string;
      created_at: number;
      kind: BenchmarkRunRecord['kind'];
      label: string;
      cpu_model: string | null;
      payload_json: string;
      total_duration_ms: number;
    }>;

    return rows.map((r) => {
      let parsed: {
        cpu?: BenchmarkRunRecord['cpu'];
        memory?: BenchmarkRunRecord['memory'];
        storage?: BenchmarkRunRecord['storage'];
      } = {};
      try {
        parsed = JSON.parse(r.payload_json) as typeof parsed;
      } catch {
        // ignore
      }
      return {
        id: r.id,
        createdAt: r.created_at,
        kind: r.kind,
        label: r.label,
        cpuModel: r.cpu_model,
        cpu: parsed.cpu ?? null,
        memory: parsed.memory ?? null,
        storage: parsed.storage ?? null,
        totalDurationMs: r.total_duration_ms
      };
    });
  }

  insertBenchmarkRun(run: BenchmarkRunRecord): void {
    if (!this.db) throw new Error('Banco SQLite indisponível.');
    const payload = JSON.stringify({
      cpu: run.cpu,
      memory: run.memory,
      storage: run.storage
    });
    this.db
      .prepare(
        `INSERT INTO benchmark_runs (id, created_at, kind, label, cpu_model, payload_json, total_duration_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        run.id,
        run.createdAt,
        run.kind,
        run.label.slice(0, 120),
        run.cpuModel,
        payload,
        run.totalDurationMs
      );
  }

  deleteBenchmarkRun(id: string): boolean {
    if (!this.db) return false;
    const exists = this.db.prepare('SELECT id FROM benchmark_runs WHERE id = ?').get(id);
    if (!exists) return false;
    this.db.prepare('DELETE FROM benchmark_runs WHERE id = ?').run(id);
    return true;
  }

  // ---------------- Pendências de Driver de Vídeo (v7) ----------------

  listPendingGpuUpdates(limit = 30): PendingGpuUpdateRecord[] {
    if (!this.db) return [];
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const rows = this.db
      .prepare(
        `SELECT id, gpu_id, gpu_name, vendor, expected_driver_version, expected_app_name,
                previous_driver_version, created_at, status, resolved_at
         FROM gpu_driver_pending
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(safeLimit) as Array<{
      id: string;
      gpu_id: string;
      gpu_name: string;
      vendor: PendingGpuUpdateRecord['vendor'];
      expected_driver_version: string | null;
      expected_app_name: string | null;
      previous_driver_version: string | null;
      created_at: number;
      status: PendingGpuUpdateRecord['status'];
      resolved_at: number | null;
    }>;

    return rows.map((r) => ({
      id: r.id,
      gpuId: r.gpu_id,
      gpuName: r.gpu_name,
      vendor: r.vendor,
      expectedDriverVersion: r.expected_driver_version,
      expectedAppName: r.expected_app_name,
      previousDriverVersion: r.previous_driver_version,
      createdAt: r.created_at,
      status: r.status,
      resolvedAt: r.resolved_at
    }));
  }

  upsertPendingGpuUpdate(rec: PendingGpuUpdateRecord): void {
    if (!this.db) return;
    this.db
      .prepare(
        `INSERT OR REPLACE INTO gpu_driver_pending (
          id, gpu_id, gpu_name, vendor, expected_driver_version, expected_app_name,
          previous_driver_version, created_at, status, resolved_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rec.id,
        rec.gpuId,
        rec.gpuName.slice(0, 160),
        rec.vendor,
        rec.expectedDriverVersion,
        rec.expectedAppName,
        rec.previousDriverVersion,
        rec.createdAt,
        rec.status,
        rec.resolvedAt
      );
  }

  // ==================== Central de Drivers (SQLite v8) ====================
  listIgnoredDriverVersions(): IgnoredDriverVersionRecord[] {
    if (!this.db) return [];
    const rows = this.db
      .prepare(
        `SELECT device_instance_id, offer_id, version, ignored_at
         FROM driver_ignored_versions
         ORDER BY ignored_at DESC`
      )
      .all() as Array<{
      device_instance_id: string;
      offer_id: string;
      version: string;
      ignored_at: number;
    }>;
    return rows.map((r) => ({
      deviceInstanceId: r.device_instance_id,
      offerId: r.offer_id,
      version: r.version,
      ignoredAt: r.ignored_at
    }));
  }

  ignoreDriverVersion(rec: IgnoredDriverVersionRecord): void {
    if (!this.db) return;
    this.db
      .prepare(
        `INSERT OR REPLACE INTO driver_ignored_versions (
          device_instance_id, offer_id, version, ignored_at
        ) VALUES (?, ?, ?, ?)`
      )
      .run(rec.deviceInstanceId, rec.offerId, rec.version, rec.ignoredAt);
  }

  unignoreDriverVersion(deviceInstanceId: string, offerId: string, version?: string): void {
    if (!this.db) return;
    if (version) {
      this.db
        .prepare(
          `DELETE FROM driver_ignored_versions
           WHERE device_instance_id = ? AND offer_id = ? AND version = ?`
        )
        .run(deviceInstanceId, offerId, version);
    } else {
      this.db
        .prepare(
          `DELETE FROM driver_ignored_versions
           WHERE device_instance_id = ? AND offer_id = ?`
        )
        .run(deviceInstanceId, offerId);
    }
  }

  listPendingDriverReboots(onlyPending = false): PendingDriverRebootRecord[] {
    if (!this.db) return [];
    const sql = onlyPending
      ? `SELECT * FROM driver_pending_reboot WHERE status = 'pending' ORDER BY created_at DESC LIMIT 50`
      : `SELECT * FROM driver_pending_reboot ORDER BY created_at DESC LIMIT 50`;
    const rows = this.db.prepare(sql).all() as Array<{
      id: string;
      device_instance_id: string;
      device_name: string;
      offer_id: string;
      expected_version: string | null;
      previous_version: string | null;
      previous_inf: string | null;
      created_at: number;
      status: PendingDriverRebootRecord['status'];
      resolved_at: number | null;
    }>;
    return rows.map((r) => ({
      id: r.id,
      deviceInstanceId: r.device_instance_id,
      deviceName: r.device_name,
      offerId: r.offer_id,
      expectedVersion: r.expected_version,
      previousVersion: r.previous_version,
      previousInf: r.previous_inf,
      createdAt: r.created_at,
      status: r.status,
      resolvedAt: r.resolved_at
    }));
  }

  upsertPendingDriverReboot(rec: PendingDriverRebootRecord): void {
    if (!this.db) return;
    this.db
      .prepare(
        `INSERT OR REPLACE INTO driver_pending_reboot (
          id, device_instance_id, device_name, offer_id, expected_version,
          previous_version, previous_inf, created_at, status, resolved_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rec.id,
        rec.deviceInstanceId,
        rec.deviceName.slice(0, 160),
        rec.offerId,
        rec.expectedVersion,
        rec.previousVersion,
        rec.previousInf,
        rec.createdAt,
        rec.status,
        rec.resolvedAt
      );
  }

  // ---------------- Deep Clean — Quarentena (schema v9) ----------------

  insertQuarantineItem(item: {
    id: string;
    planId: string;
    ruleId: string;
    originalPath: string;
    quarantinePath: string;
    fileName: string;
    sizeBytes: number;
    sha256: string;
    createdAt: number;
    expiresAt: number;
  }): void {
    if (!this.db) return;
    this.db
      .prepare(
        `INSERT INTO deep_clean_quarantine (
          id, plan_id, rule_id, original_path, quarantine_path, file_name,
          size_bytes, sha256, created_at, expires_at, restored_at, purged_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`
      )
      .run(
        item.id,
        item.planId,
        item.ruleId,
        item.originalPath,
        item.quarantinePath,
        item.fileName.slice(0, 260),
        item.sizeBytes,
        item.sha256,
        item.createdAt,
        item.expiresAt
      );
  }

  listActiveQuarantineItems(limit = 300): Array<{
    id: string;
    planId: string;
    ruleId: string;
    originalPath: string;
    quarantinePath: string;
    fileName: string;
    sizeBytes: number;
    sha256: string;
    createdAt: number;
    expiresAt: number;
    restoredAt: number | null;
    purgedAt: number | null;
  }> {
    if (!this.db) return [];
    const rows = this.db
      .prepare(
        `SELECT id, plan_id, rule_id, original_path, quarantine_path, file_name,
                size_bytes, sha256, created_at, expires_at, restored_at, purged_at
         FROM deep_clean_quarantine
         WHERE restored_at IS NULL AND purged_at IS NULL
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(limit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      planId: String(r.plan_id),
      ruleId: String(r.rule_id),
      originalPath: String(r.original_path),
      quarantinePath: String(r.quarantine_path),
      fileName: String(r.file_name),
      sizeBytes: Number(r.size_bytes),
      sha256: String(r.sha256),
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
      restoredAt: r.restored_at === null ? null : Number(r.restored_at),
      purgedAt: r.purged_at === null ? null : Number(r.purged_at)
    }));
  }

  getQuarantineItem(id: string): {
    id: string;
    planId: string;
    ruleId: string;
    originalPath: string;
    quarantinePath: string;
    fileName: string;
    sizeBytes: number;
    sha256: string;
    createdAt: number;
    expiresAt: number;
    restoredAt: number | null;
    purgedAt: number | null;
  } | null {
    if (!this.db) return null;
    const r = this.db
      .prepare(
        `SELECT id, plan_id, rule_id, original_path, quarantine_path, file_name,
                size_bytes, sha256, created_at, expires_at, restored_at, purged_at
         FROM deep_clean_quarantine WHERE id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      planId: String(r.plan_id),
      ruleId: String(r.rule_id),
      originalPath: String(r.original_path),
      quarantinePath: String(r.quarantine_path),
      fileName: String(r.file_name),
      sizeBytes: Number(r.size_bytes),
      sha256: String(r.sha256),
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
      restoredAt: r.restored_at === null ? null : Number(r.restored_at),
      purgedAt: r.purged_at === null ? null : Number(r.purged_at)
    };
  }

  markQuarantineRestored(id: string, ts = Date.now()): void {
    if (!this.db) return;
    this.db.prepare(`UPDATE deep_clean_quarantine SET restored_at = ? WHERE id = ?`).run(ts, id);
  }

  markQuarantinePurged(id: string, ts = Date.now()): void {
    if (!this.db) return;
    this.db.prepare(`UPDATE deep_clean_quarantine SET purged_at = ? WHERE id = ?`).run(ts, id);
  }

  close(): void {
    try {
      this.db?.close();
    } catch {
      // ignore
    } finally {
      this.db = null;
    }
  }
}

function safeParseIds(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
