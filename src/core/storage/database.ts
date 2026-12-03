import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { LogEntry, LogLevel, OperationRecord } from '@shared/types/app';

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

/**
 * Camada SQLite usando `node:sqlite` (embutido no Node.js 24 / Electron 45).
 * Evita compilação de módulos nativos (better-sqlite3/node-gyp) e reduz o peso
 * do instalador. Caso o módulo não esteja disponível em algum ambiente, opera
 * em modo degradado sem travar o aplicativo.
 */
export class CoreDatabase {
  private db: SqliteDatabase | null = null;
  private initError: string | null = null;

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

        -- Tabela preparada para snapshots do modulo de backup/restauracao (v0.2.0)
        CREATE TABLE IF NOT EXISTS snapshots (
          id TEXT PRIMARY KEY,
          created_at INTEGER NOT NULL,
          label TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          sha256 TEXT NOT NULL
        );
      `);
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

  insertLog(level: LogLevel, scope: string, message: string, data?: unknown): void {
    if (!this.db) return;
    try {
      const serialized = data === undefined ? null : JSON.stringify(data).slice(0, 8192);
      this.db
        .prepare('INSERT INTO logs (ts, level, scope, message, data) VALUES (?, ?, ?, ?, ?)')
        .run(Date.now(), level, scope.slice(0, 64), message.slice(0, 2048), serialized);
      // Mantém no máximo 5000 registros recentes para não crescer indefinidamente.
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
      kind: 'simulation' | 'detection';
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
