import type { DebloatSnapshotPayload, DebloatSnapshotTrigger } from '@shared/types/debloat-backup';
import type { SqliteDatabase } from '../migrations';

export interface RawDebloatSnapshotRow {
  id: string;
  created_at: number;
  label: string;
  trigger_kind: DebloatSnapshotTrigger;
  payload_json: string;
  sha256: string;
}

export function insertDebloatSnapshot(
  db: SqliteDatabase | null,
  id: string,
  createdAt: number,
  label: string,
  trigger: DebloatSnapshotTrigger,
  payload: DebloatSnapshotPayload,
  sha256: string
): void {
  if (!db) throw new Error('Banco SQLite indisponível para salvar snapshot do Debloat.');
  db.prepare(
    'INSERT INTO debloat_snapshots (id, created_at, label, trigger_kind, payload_json, sha256) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, createdAt, label.slice(0, 180), trigger, JSON.stringify(payload), sha256);
}

export function updateDebloatSnapshotPayload(
  db: SqliteDatabase | null,
  id: string,
  payload: DebloatSnapshotPayload,
  sha256: string
): void {
  if (!db) throw new Error('Banco SQLite indisponível.');
  db.prepare('UPDATE debloat_snapshots SET payload_json = ?, sha256 = ? WHERE id = ?').run(
    JSON.stringify(payload),
    sha256,
    id
  );
}

export function listDebloatSnapshotsRaw(db: SqliteDatabase | null, limit = 100): RawDebloatSnapshotRow[] {
  if (!db) return [];
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 200);
  return db
    .prepare(
      'SELECT id, created_at, label, trigger_kind, payload_json, sha256 FROM debloat_snapshots ORDER BY created_at DESC LIMIT ?'
    )
    .all(safeLimit) as RawDebloatSnapshotRow[];
}

export function getDebloatSnapshotRaw(db: SqliteDatabase | null, id: string): RawDebloatSnapshotRow | null {
  if (!db) return null;
  const row = db
    .prepare('SELECT id, created_at, label, trigger_kind, payload_json, sha256 FROM debloat_snapshots WHERE id = ?')
    .get(id) as RawDebloatSnapshotRow | undefined;
  return row ?? null;
}

export function deleteDebloatSnapshot(db: SqliteDatabase | null, id: string): boolean {
  if (!db) return false;
  const exists = db.prepare('SELECT id FROM debloat_snapshots WHERE id = ?').get(id);
  if (!exists) return false;
  db.prepare('DELETE FROM debloat_snapshots WHERE id = ?').run(id);
  return true;
}
