import type { BackupSnapshotPayload } from '@shared/types/backup';
import type {
  IgnoredDriverVersionRecord,
  PendingDriverRebootRecord
} from '@shared/types/drivers-center';
import type { GamePlatform, GameProfile, GpuPreferenceMode } from '@shared/types/gaming';
import type { PendingGpuUpdateRecord } from '@shared/types/gpu-drivers';
import type { BenchmarkRunRecord } from '@shared/types/v050';
import type { SqliteDatabase } from '../migrations';

export interface RawSnapshotRow {
  id: string;
  created_at: number;
  label: string;
  payload_json: string;
  sha256: string;
}

export function insertSnapshot(
  db: SqliteDatabase | null,
  id: string,
  createdAt: number,
  label: string,
  payload: BackupSnapshotPayload,
  sha256: string
): void {
  if (!db) throw new Error('Banco SQLite indisponível para salvar snapshot.');
  db.prepare('INSERT INTO snapshots (id, created_at, label, payload_json, sha256) VALUES (?, ?, ?, ?, ?)').run(
    id,
    createdAt,
    label.slice(0, 180),
    JSON.stringify(payload),
    sha256
  );
}

export function updateSnapshotPayload(
  db: SqliteDatabase | null,
  id: string,
  payload: BackupSnapshotPayload,
  sha256: string
): void {
  if (!db) throw new Error('Banco SQLite indisponível.');
  db.prepare('UPDATE snapshots SET payload_json = ?, sha256 = ? WHERE id = ?').run(JSON.stringify(payload), sha256, id);
}

export function listSnapshotsRaw(db: SqliteDatabase | null, limit = 100): RawSnapshotRow[] {
  if (!db) return [];
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 200);
  return db
    .prepare('SELECT id, created_at, label, payload_json, sha256 FROM snapshots ORDER BY created_at DESC LIMIT ?')
    .all(safeLimit) as RawSnapshotRow[];
}

export function getSnapshotRaw(db: SqliteDatabase | null, id: string): RawSnapshotRow | null {
  if (!db) return null;
  const row = db
    .prepare('SELECT id, created_at, label, payload_json, sha256 FROM snapshots WHERE id = ?')
    .get(id) as RawSnapshotRow | undefined;
  return row ?? null;
}

export function deleteSnapshot(db: SqliteDatabase | null, id: string): boolean {
  if (!db) return false;
  const exists = db.prepare('SELECT id FROM snapshots WHERE id = ?').get(id);
  if (!exists) return false;
  db.prepare('DELETE FROM snapshots WHERE id = ?').run(id);
  return true;
}

export function listGameProfiles(db: SqliteDatabase | null): GameProfile[] {
  if (!db) return [];
  const rows = db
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

export function upsertGameProfile(db: SqliteDatabase | null, profile: GameProfile): void {
  if (!db) throw new Error('Banco SQLite indisponível.');
  db.prepare(
    `INSERT OR REPLACE INTO game_profiles (
      game_id, game_name, platform, executable_path, gpu_preference, preferred_power_plan_guid, notes, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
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

export function deleteGameProfile(db: SqliteDatabase | null, gameId: string): boolean {
  if (!db) return false;
  const exists = db.prepare('SELECT game_id FROM game_profiles WHERE game_id = ?').get(gameId);
  if (!exists) return false;
  db.prepare('DELETE FROM game_profiles WHERE game_id = ?').run(gameId);
  return true;
}

export function listBenchmarkRuns(db: SqliteDatabase | null, limit = 50): BenchmarkRunRecord[] {
  if (!db) return [];
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  const rows = db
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

export function insertBenchmarkRun(db: SqliteDatabase | null, run: BenchmarkRunRecord): void {
  if (!db) throw new Error('Banco SQLite indisponível.');
  const payload = JSON.stringify({
    cpu: run.cpu,
    memory: run.memory,
    storage: run.storage
  });
  db.prepare(
    `INSERT INTO benchmark_runs (id, created_at, kind, label, cpu_model, payload_json, total_duration_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(run.id, run.createdAt, run.kind, run.label.slice(0, 120), run.cpuModel, payload, run.totalDurationMs);
}

export function deleteBenchmarkRun(db: SqliteDatabase | null, id: string): boolean {
  if (!db) return false;
  const exists = db.prepare('SELECT id FROM benchmark_runs WHERE id = ?').get(id);
  if (!exists) return false;
  db.prepare('DELETE FROM benchmark_runs WHERE id = ?').run(id);
  return true;
}

export function listPendingGpuUpdates(db: SqliteDatabase | null, limit = 30): PendingGpuUpdateRecord[] {
  if (!db) return [];
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const rows = db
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

export function upsertPendingGpuUpdate(db: SqliteDatabase | null, rec: PendingGpuUpdateRecord): void {
  if (!db) return;
  db.prepare(
    `INSERT OR REPLACE INTO gpu_driver_pending (
      id, gpu_id, gpu_name, vendor, expected_driver_version, expected_app_name,
      previous_driver_version, created_at, status, resolved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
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

export function listIgnoredDriverVersions(db: SqliteDatabase | null): IgnoredDriverVersionRecord[] {
  if (!db) return [];
  const rows = db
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

export function ignoreDriverVersion(db: SqliteDatabase | null, rec: IgnoredDriverVersionRecord): void {
  if (!db) return;
  db.prepare(
    `INSERT OR REPLACE INTO driver_ignored_versions (
      device_instance_id, offer_id, version, ignored_at
    ) VALUES (?, ?, ?, ?)`
  ).run(rec.deviceInstanceId, rec.offerId, rec.version, rec.ignoredAt);
}

export function unignoreDriverVersion(
  db: SqliteDatabase | null,
  deviceInstanceId: string,
  offerId: string,
  version?: string
): void {
  if (!db) return;
  if (version) {
    db.prepare(
      `DELETE FROM driver_ignored_versions
       WHERE device_instance_id = ? AND offer_id = ? AND version = ?`
    ).run(deviceInstanceId, offerId, version);
  } else {
    db.prepare(
      `DELETE FROM driver_ignored_versions
       WHERE device_instance_id = ? AND offer_id = ?`
    ).run(deviceInstanceId, offerId);
  }
}

export function listPendingDriverReboots(
  db: SqliteDatabase | null,
  onlyPending = false
): PendingDriverRebootRecord[] {
  if (!db) return [];
  const sql = onlyPending
    ? `SELECT * FROM driver_pending_reboot WHERE status = 'pending' ORDER BY created_at DESC LIMIT 50`
    : `SELECT * FROM driver_pending_reboot ORDER BY created_at DESC LIMIT 50`;
  const rows = db.prepare(sql).all() as Array<{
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

export function upsertPendingDriverReboot(db: SqliteDatabase | null, rec: PendingDriverRebootRecord): void {
  if (!db) return;
  db.prepare(
    `INSERT OR REPLACE INTO driver_pending_reboot (
      id, device_instance_id, device_name, offer_id, expected_version,
      previous_version, previous_inf, created_at, status, resolved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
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
