import type { SqliteDatabase } from '../migrations';

export interface QuarantineInsertInput {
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
}

export interface QuarantineDbRow extends QuarantineInsertInput {
  restoredAt: number | null;
  purgedAt: number | null;
}

function mapQuarantineRow(r: Record<string, unknown>): QuarantineDbRow {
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

export function insertQuarantineItem(db: SqliteDatabase | null, item: QuarantineInsertInput): void {
  if (!db) return;
  db.prepare(
    `INSERT INTO deep_clean_quarantine (
      id, plan_id, rule_id, original_path, quarantine_path, file_name,
      size_bytes, sha256, created_at, expires_at, restored_at, purged_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`
  ).run(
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

export function getActiveQuarantineTotals(db: SqliteDatabase | null): { activeCount: number; occupiedBytes: number } {
  if (!db) return { activeCount: 0, occupiedBytes: 0 };
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS total_bytes
       FROM deep_clean_quarantine
       WHERE restored_at IS NULL AND purged_at IS NULL`
    )
    .get() as { cnt?: number; total_bytes?: number } | undefined;
  return {
    activeCount: Number(row?.cnt ?? 0),
    occupiedBytes: Number(row?.total_bytes ?? 0)
  };
}

export function listActiveQuarantineItems(
  db: SqliteDatabase | null,
  limit = 50,
  offset = 0
): QuarantineDbRow[] {
  if (!db) return [];
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 500);
  const safeOffset = Math.max(Math.trunc(offset), 0);
  const rows = db
    .prepare(
      `SELECT id, plan_id, rule_id, original_path, quarantine_path, file_name,
              size_bytes, sha256, created_at, expires_at, restored_at, purged_at
       FROM deep_clean_quarantine
       WHERE restored_at IS NULL AND purged_at IS NULL
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(safeLimit, safeOffset) as Array<Record<string, unknown>>;
  return rows.map(mapQuarantineRow);
}

export function getQuarantineItem(db: SqliteDatabase | null, id: string): QuarantineDbRow | null {
  if (!db) return null;
  const r = db
    .prepare(
      `SELECT id, plan_id, rule_id, original_path, quarantine_path, file_name,
              size_bytes, sha256, created_at, expires_at, restored_at, purged_at
       FROM deep_clean_quarantine WHERE id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return r ? mapQuarantineRow(r) : null;
}

export function markQuarantineRestored(db: SqliteDatabase | null, id: string, ts = Date.now()): void {
  if (!db) return;
  db.prepare(`UPDATE deep_clean_quarantine SET restored_at = ? WHERE id = ?`).run(ts, id);
}

export function markQuarantinePurged(db: SqliteDatabase | null, id: string, ts = Date.now()): void {
  if (!db) return;
  db.prepare(`UPDATE deep_clean_quarantine SET purged_at = ? WHERE id = ?`).run(ts, id);
}
