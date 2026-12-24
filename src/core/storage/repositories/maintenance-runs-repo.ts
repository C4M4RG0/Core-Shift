import type { MaintenanceRunHistoryRecord } from '@shared/types/maintenance';
import type { SqliteDatabase } from '../migrations';

export interface MaintenanceRunStartInput {
  id: string;
  runId: string;
  opId: string;
  title: string;
  command: string;
  targetDrive: string | null;
  volumeIdShort: string | null;
  isAdmin: boolean;
  startedAt: number;
  initialStatus?: 'started' | 'not-started' | 'not-needed' | 'awaiting-decision';
  summary?: string | null;
}

export interface MaintenanceRunFinishPatch {
  status: string;
  exitCode: number | null;
  terminationReason: string | null;
  durationMs: number | null;
  summary: string | null;
  error: string | null;
  finishedAt: number;
}

export function recordMaintenanceRunStart(db: SqliteDatabase, rec: MaintenanceRunStartInput): void {
  const status = rec.initialStatus ?? 'started';
  const finishedAt = status === 'started' ? null : rec.startedAt;
  db.prepare(
    `INSERT INTO maintenance_runs (
       id, run_id, op_id, title, command, target_drive, volume_id_short,
       is_admin, status, exit_code, termination_reason, duration_ms,
       summary, error, started_at, finished_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, NULL, ?, ?)`
  ).run(
    rec.id,
    rec.runId,
    rec.opId,
    rec.title,
    rec.command,
    rec.targetDrive,
    rec.volumeIdShort,
    rec.isAdmin ? 1 : 0,
    status,
    rec.summary ?? null,
    rec.startedAt,
    finishedAt
  );
}

export function updateMaintenanceRunFinish(
  db: SqliteDatabase,
  id: string,
  patch: MaintenanceRunFinishPatch
): void {
  db.prepare(
    `UPDATE maintenance_runs
     SET status = ?, exit_code = ?, termination_reason = ?, duration_ms = ?,
         summary = ?, error = ?, finished_at = ?
     WHERE id = ?`
  ).run(
    patch.status,
    patch.exitCode,
    patch.terminationReason,
    patch.durationMs,
    patch.summary,
    patch.error,
    patch.finishedAt,
    id
  );
}

export function reconcileInterruptedMaintenanceRuns(db: SqliteDatabase): number {
  const now = Date.now();
  const res = db
    .prepare(
      `UPDATE maintenance_runs
       SET status = 'unknown-result',
           summary = 'Resultado desconhecido — o aplicativo foi encerrado antes da conclusão desta operação.',
           finished_at = ?
       WHERE status = 'started'`
    )
    .run(now) as { changes?: number };
  return Number(res?.changes ?? 0);
}

export function listMaintenanceRuns(db: SqliteDatabase, limit = 100): MaintenanceRunHistoryRecord[] {
  const rows = db
    .prepare(
      `SELECT id, run_id, op_id, title, command, target_drive, volume_id_short,
              is_admin, status, exit_code, termination_reason, duration_ms,
              summary, error, started_at, finished_at
       FROM maintenance_runs
       ORDER BY started_at DESC
       LIMIT ?`
    )
    .all(Math.min(Math.max(limit, 1), 500)) as Array<{
    id: string;
    run_id: string;
    op_id: string;
    title: string;
    command: string;
    target_drive: string | null;
    volume_id_short: string | null;
    is_admin: number;
    status: string;
    exit_code: number | null;
    termination_reason: string | null;
    duration_ms: number | null;
    summary: string | null;
    error: string | null;
    started_at: number;
    finished_at: number | null;
  }>;

  return rows.map((r) => ({
    id: r.id,
    runId: r.run_id,
    opId: r.op_id,
    title: r.title,
    command: r.command,
    targetDrive: r.target_drive,
    volumeIdShort: r.volume_id_short,
    isAdmin: r.is_admin === 1,
    status: r.status,
    exitCode: r.exit_code,
    terminationReason: r.termination_reason,
    durationMs: r.duration_ms,
    summary: r.summary,
    error: r.error,
    startedAt: r.started_at,
    finishedAt: r.finished_at
  }));
}
