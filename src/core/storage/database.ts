import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AlertEventRecord, AlertRule } from '@shared/types/alerts';
import type { LogEntry, LogLevel, OperationRecord } from '@shared/types/app';
import type { BackupSnapshotPayload } from '@shared/types/backup';
import type { DebloatSnapshotPayload, DebloatSnapshotTrigger } from '@shared/types/debloat-backup';
import type { DuplicateRemovalBatchPayload, DuplicateRemovalMode } from '@shared/types/duplicates';
import type { BatteryTrendPoint } from '@shared/types/battery-sleep';
import type {
  IgnoredDriverVersionRecord,
  PendingDriverRebootRecord
} from '@shared/types/drivers-center';
import type { GameProfile } from '@shared/types/gaming';
import type { PendingGpuUpdateRecord } from '@shared/types/gpu-drivers';
import type { InventoryCaptureRecord, InventoryCaptureSummary } from '@shared/types/inventory';
import type { MaintenanceRunHistoryRecord } from '@shared/types/maintenance';
import type { BenchmarkRunRecord } from '@shared/types/v050';
import {
  LATEST_SCHEMA_VERSION,
  runDatabaseMigrations,
  type SqliteDatabase
} from './migrations';
import * as diagRepo from './repositories/diagnostics-repo';
import * as gdRepo from './repositories/gaming-drivers-repo';
import * as dcRepo from './repositories/deep-clean-repo';
import * as debloatSnapRepo from './repositories/debloat-snapshots-repo';
import * as dupRemRepo from './repositories/duplicate-removals-repo';
import * as maintRunsRepo from './repositories/maintenance-runs-repo';

export { LATEST_SCHEMA_VERSION };

/**
 * Camada SQLite usando `node:sqlite` (embutido no Node.js 24 / Electron 45)
 * com migrações versionadas idempotentes e repositórios por domínio.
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

      this.currentSchemaVersion = runDatabaseMigrations(db);
      this.db = db;
    } catch (err) {
      this.initError = err instanceof Error ? err.message : String(err);
      this.db = null;
    }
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
    diagRepo.insertInventoryCapture(this.db, record);
  }
  listInventoryCaptures(limit = 50): InventoryCaptureSummary[] {
    return diagRepo.listInventoryCaptures(this.db, limit);
  }
  getInventoryCapture(id: string): InventoryCaptureRecord | null {
    return diagRepo.getInventoryCapture(this.db, id);
  }
  deleteInventoryCapture(id: string): boolean {
    return diagRepo.deleteInventoryCapture(this.db, id);
  }

  // ---------------- Amostras de Bateria (v3) ----------------
  insertBatterySample(point: BatteryTrendPoint): void {
    diagRepo.insertBatterySample(this.db, point);
  }
  listBatterySamples(limit = 90): BatteryTrendPoint[] {
    return diagRepo.listBatterySamples(this.db, limit);
  }

  // ---------------- Alertas Locais (v4) ----------------
  listAlertRules(): AlertRule[] {
    return diagRepo.listAlertRules(this.db);
  }
  upsertAlertRule(rule: AlertRule): void {
    diagRepo.upsertAlertRule(this.db, rule);
  }
  deleteAlertRule(id: string): boolean {
    return diagRepo.deleteAlertRule(this.db, id);
  }
  insertAlertEvent(event: AlertEventRecord): void {
    diagRepo.insertAlertEvent(this.db, event);
  }
  listAlertEvents(limit = 100): AlertEventRecord[] {
    return diagRepo.listAlertEvents(this.db, limit);
  }
  clearAlertEvents(): void {
    diagRepo.clearAlertEvents(this.db);
  }

  // ---------------- Snapshots de Backup e Restauração (v0.2.0) ----------------
  insertSnapshot(id: string, createdAt: number, label: string, payload: BackupSnapshotPayload, sha256: string): void {
    gdRepo.insertSnapshot(this.db, id, createdAt, label, payload, sha256);
  }
  updateSnapshotPayload(id: string, payload: BackupSnapshotPayload, sha256: string): void {
    gdRepo.updateSnapshotPayload(this.db, id, payload, sha256);
  }
  listSnapshotsRaw(limit = 100): gdRepo.RawSnapshotRow[] {
    return gdRepo.listSnapshotsRaw(this.db, limit);
  }
  getSnapshotRaw(id: string): gdRepo.RawSnapshotRow | null {
    return gdRepo.getSnapshotRaw(this.db, id);
  }
  deleteSnapshot(id: string): boolean {
    return gdRepo.deleteSnapshot(this.db, id);
  }

  // ---------------- Perfis de Jogos (v5) ----------------
  listGameProfiles(): GameProfile[] {
    return gdRepo.listGameProfiles(this.db);
  }
  upsertGameProfile(profile: GameProfile): void {
    gdRepo.upsertGameProfile(this.db, profile);
  }
  deleteGameProfile(gameId: string): boolean {
    return gdRepo.deleteGameProfile(this.db, gameId);
  }

  // ---------------- Benchmarks (v6) ----------------
  listBenchmarkRuns(limit = 50): BenchmarkRunRecord[] {
    return gdRepo.listBenchmarkRuns(this.db, limit);
  }
  insertBenchmarkRun(run: BenchmarkRunRecord): void {
    gdRepo.insertBenchmarkRun(this.db, run);
  }
  deleteBenchmarkRun(id: string): boolean {
    return gdRepo.deleteBenchmarkRun(this.db, id);
  }

  // ---------------- Pendências de Driver de Vídeo (v7) ----------------
  listPendingGpuUpdates(limit = 30): PendingGpuUpdateRecord[] {
    return gdRepo.listPendingGpuUpdates(this.db, limit);
  }
  upsertPendingGpuUpdate(rec: PendingGpuUpdateRecord): void {
    gdRepo.upsertPendingGpuUpdate(this.db, rec);
  }

  // ==================== Central de Drivers (SQLite v8) ====================
  listIgnoredDriverVersions(): IgnoredDriverVersionRecord[] {
    return gdRepo.listIgnoredDriverVersions(this.db);
  }
  ignoreDriverVersion(rec: IgnoredDriverVersionRecord): void {
    gdRepo.ignoreDriverVersion(this.db, rec);
  }
  unignoreDriverVersion(deviceInstanceId: string, offerId: string, version?: string): void {
    gdRepo.unignoreDriverVersion(this.db, deviceInstanceId, offerId, version);
  }
  listPendingDriverReboots(onlyPending = false): PendingDriverRebootRecord[] {
    return gdRepo.listPendingDriverReboots(this.db, onlyPending);
  }
  upsertPendingDriverReboot(rec: PendingDriverRebootRecord): void {
    gdRepo.upsertPendingDriverReboot(this.db, rec);
  }

  // ---------------- Deep Clean — Quarentena (schema v9) ----------------
  insertQuarantineItem(item: dcRepo.QuarantineInsertInput): void {
    dcRepo.insertQuarantineItem(this.db, item);
  }
  getActiveQuarantineTotals(): { activeCount: number; occupiedBytes: number } {
    return dcRepo.getActiveQuarantineTotals(this.db);
  }
  listActiveQuarantineItems(limit = 50, offset = 0): dcRepo.QuarantineDbRow[] {
    return dcRepo.listActiveQuarantineItems(this.db, limit, offset);
  }
  getQuarantineItem(id: string): dcRepo.QuarantineDbRow | null {
    return dcRepo.getQuarantineItem(this.db, id);
  }
  markQuarantineRestored(id: string, ts = Date.now()): void {
    dcRepo.markQuarantineRestored(this.db, id, ts);
  }
  markQuarantinePurged(id: string, ts = Date.now()): void {
    dcRepo.markQuarantinePurged(this.db, id, ts);
  }
  listAllRegisteredQuarantinePaths(): Set<string> {
    return dcRepo.listAllRegisteredQuarantinePaths(this.db);
  }

  // ---------------- Snapshots de Restauração do Debloat (schema v10) ----------------
  insertDebloatSnapshot(
    id: string,
    createdAt: number,
    label: string,
    trigger: DebloatSnapshotTrigger,
    payload: DebloatSnapshotPayload,
    sha256: string
  ): void {
    debloatSnapRepo.insertDebloatSnapshot(this.db, id, createdAt, label, trigger, payload, sha256);
  }
  updateDebloatSnapshotPayload(id: string, payload: DebloatSnapshotPayload, sha256: string): void {
    debloatSnapRepo.updateDebloatSnapshotPayload(this.db, id, payload, sha256);
  }
  listDebloatSnapshotsRaw(limit = 100): debloatSnapRepo.RawDebloatSnapshotRow[] {
    return debloatSnapRepo.listDebloatSnapshotsRaw(this.db, limit);
  }
  getDebloatSnapshotRaw(id: string): debloatSnapRepo.RawDebloatSnapshotRow | null {
    return debloatSnapRepo.getDebloatSnapshotRaw(this.db, id);
  }
  deleteDebloatSnapshot(id: string): boolean {
    return debloatSnapRepo.deleteDebloatSnapshot(this.db, id);
  }

  // ---------------- Remoções de Duplicados (schema v11) ----------------
  insertDuplicateRemovalBatch(
    id: string,
    createdAt: number,
    label: string,
    mode: DuplicateRemovalMode,
    freedBytes: number,
    payload: DuplicateRemovalBatchPayload,
    sha256: string
  ): void {
    dupRemRepo.insertDuplicateRemovalBatch(this.db, id, createdAt, label, mode, freedBytes, payload, sha256);
  }
  updateDuplicateRemovalBatchPayload(id: string, payload: DuplicateRemovalBatchPayload, sha256: string): void {
    dupRemRepo.updateDuplicateRemovalBatchPayload(this.db, id, payload, sha256);
  }
  deleteDuplicateRemovalBatch(id: string): void {
    dupRemRepo.deleteDuplicateRemovalBatch(this.db, id);
  }
  listDuplicateRemovalBatchesRaw(limit = 100): dupRemRepo.RawDuplicateRemovalRow[] {
    return dupRemRepo.listDuplicateRemovalBatchesRaw(this.db, limit);
  }
  getDuplicateRemovalBatchRaw(id: string): dupRemRepo.RawDuplicateRemovalRow | null {
    return dupRemRepo.getDuplicateRemovalBatchRaw(this.db, id);
  }

  // ---------------- Histórico da Manutenção do sistema (schema v12) ----------------
  recordMaintenanceRunStart(rec: maintRunsRepo.MaintenanceRunStartInput): void {
    if (!this.db) throw new Error('Banco de dados indisponível para gravar início da manutenção.');
    maintRunsRepo.recordMaintenanceRunStart(this.db, rec);
  }
  updateMaintenanceRunFinish(id: string, patch: maintRunsRepo.MaintenanceRunFinishPatch): void {
    if (!this.db) throw new Error('Banco de dados indisponível para gravar resultado da manutenção.');
    maintRunsRepo.updateMaintenanceRunFinish(this.db, id, patch);
  }
  reconcileInterruptedMaintenanceRuns(): number {
    if (!this.db) return 0;
    return maintRunsRepo.reconcileInterruptedMaintenanceRuns(this.db);
  }
  listMaintenanceRuns(limit = 100): MaintenanceRunHistoryRecord[] {
    if (!this.db) return [];
    return maintRunsRepo.listMaintenanceRuns(this.db, limit);
  }

  // ---------------- Estado persistente chave-valor (schema v13) ----------------
  getKvState<T = unknown>(key: string): T | null {
    if (!this.db) return null;
    try {
      const row = this.db.prepare('SELECT value_json FROM app_kv_state WHERE key = ?').get(key) as
        | { value_json: string }
        | undefined;
      if (!row) return null;
      return JSON.parse(row.value_json) as T;
    } catch {
      return null;
    }
  }

  /** Como `getKvState`, mas lança em banco indisponível ou linha ilegível; `null` só quando a chave não existe. */
  readKvStateStrict(key: string): { value: unknown; updatedAt: number } | null {
    if (!this.db) throw new Error('Banco de dados indisponível para ler o estado salvo.');
    const row = this.db.prepare('SELECT value_json, updated_at FROM app_kv_state WHERE key = ?').get(key) as
      | { value_json: string; updated_at: number }
      | undefined;
    return row ? { value: JSON.parse(row.value_json) as unknown, updatedAt: row.updated_at } : null;
  }

  setKvState(key: string, value: unknown): void {
    if (!this.db) return;
    this.db
      .prepare('INSERT OR REPLACE INTO app_kv_state (key, value_json, updated_at) VALUES (?, ?, ?)')
      .run(key, JSON.stringify(value), Date.now());
  }

  deleteKvState(key: string): void {
    if (!this.db) return;
    this.db.prepare('DELETE FROM app_kv_state WHERE key = ?').run(key);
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
