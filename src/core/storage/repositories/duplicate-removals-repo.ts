import type { DuplicateRemovalBatchPayload, DuplicateRemovalMode } from '@shared/types/duplicates';
import type { SqliteDatabase } from '../migrations';

export interface RawDuplicateRemovalRow {
  id: string;
  created_at: number;
  label: string;
  mode: DuplicateRemovalMode;
  freed_bytes: number;
  payload_json: string;
  sha256: string;
}

export function insertDuplicateRemovalBatch(
  db: SqliteDatabase | null,
  id: string,
  createdAt: number,
  label: string,
  mode: DuplicateRemovalMode,
  freedBytes: number,
  payload: DuplicateRemovalBatchPayload,
  sha256: string
): void {
  if (!db) throw new Error('Banco SQLite indisponível para registrar remoção de duplicados.');
  db.prepare(
    'INSERT INTO duplicate_removals (id, created_at, label, mode, freed_bytes, payload_json, sha256) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, createdAt, label.slice(0, 180), mode, freedBytes, JSON.stringify(payload), sha256);
}

export function updateDuplicateRemovalBatchPayload(
  db: SqliteDatabase | null,
  id: string,
  payload: DuplicateRemovalBatchPayload,
  sha256: string
): void {
  if (!db) throw new Error('Banco SQLite indisponível.');
  db.prepare(
    'UPDATE duplicate_removals SET label = ?, freed_bytes = ?, payload_json = ?, sha256 = ? WHERE id = ?'
  ).run(payload.label.slice(0, 180), payload.freedBytes, JSON.stringify(payload), sha256, id);
}

export function deleteDuplicateRemovalBatch(db: SqliteDatabase | null, id: string): void {
  if (!db) return;
  db.prepare('DELETE FROM duplicate_removals WHERE id = ?').run(id);
}

export function listDuplicateRemovalBatchesRaw(db: SqliteDatabase | null, limit = 100): RawDuplicateRemovalRow[] {
  if (!db) return [];
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 200);
  return db
    .prepare(
      'SELECT id, created_at, label, mode, freed_bytes, payload_json, sha256 FROM duplicate_removals ORDER BY created_at DESC LIMIT ?'
    )
    .all(safeLimit) as RawDuplicateRemovalRow[];
}

export function getDuplicateRemovalBatchRaw(db: SqliteDatabase | null, id: string): RawDuplicateRemovalRow | null {
  if (!db) return null;
  const row = db
    .prepare('SELECT id, created_at, label, mode, freed_bytes, payload_json, sha256 FROM duplicate_removals WHERE id = ?')
    .get(id) as RawDuplicateRemovalRow | undefined;
  return row ?? null;
}
