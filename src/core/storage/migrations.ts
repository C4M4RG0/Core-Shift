export interface SqliteStatement {
  run(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
}

export interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

export interface Migration {
  version: number;
  name: string;
  up(db: SqliteDatabase): void;
}

export const MIGRATIONS: readonly Migration[] = [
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
  },
  {
    version: 10,
    name: 'debloat_snapshots',
    up: (db) => {
      db.exec(`
        -- Snapshots de restauracao do Debloat (v2.1.0, Etapa 2) com integridade SHA-256.
        CREATE TABLE IF NOT EXISTS debloat_snapshots (
          id TEXT PRIMARY KEY,
          created_at INTEGER NOT NULL,
          label TEXT NOT NULL,
          trigger_kind TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          sha256 TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_debloat_snapshots_created_at ON debloat_snapshots(created_at DESC);
      `);
    }
  },
  {
    version: 11,
    name: 'duplicate_removals',
    up: (db) => {
      db.exec(`
        -- Historico de remocoes reversiveis de arquivos duplicados (v2.1.0, Etapa 6) com integridade SHA-256.
        CREATE TABLE IF NOT EXISTS duplicate_removals (
          id TEXT PRIMARY KEY,
          created_at INTEGER NOT NULL,
          label TEXT NOT NULL,
          mode TEXT NOT NULL,
          freed_bytes INTEGER NOT NULL,
          payload_json TEXT NOT NULL,
          sha256 TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_duplicate_removals_created_at ON duplicate_removals(created_at DESC);
      `);
    }
  },
  {
    version: 12,
    name: 'maintenance_runs',
    up: (db) => {
      db.exec(`
        -- Historico estruturado da Manutencao do sistema gravado antes e depois de cada operacao (v2.1.2, Etapa 4).
        CREATE TABLE IF NOT EXISTS maintenance_runs (
          id TEXT PRIMARY KEY,
          run_id TEXT NOT NULL,
          op_id TEXT NOT NULL,
          title TEXT NOT NULL,
          command TEXT NOT NULL,
          target_drive TEXT,
          volume_id_short TEXT,
          is_admin INTEGER NOT NULL,
          status TEXT NOT NULL,
          exit_code INTEGER,
          termination_reason TEXT,
          duration_ms INTEGER,
          summary TEXT,
          error TEXT,
          started_at INTEGER NOT NULL,
          finished_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_maintenance_runs_run_id ON maintenance_runs(run_id, started_at DESC);
        CREATE INDEX IF NOT EXISTS idx_maintenance_runs_started_at ON maintenance_runs(started_at DESC);
      `);
    }
  },
  {
    version: 13,
    name: 'app_kv_state',
    up: (db) => {
      db.exec(`
        -- Estado persistente chave-valor (v3.0.0): plano de energia anterior, GPU anterior de perfis, modo anterior de serviços e ciência de alertas.
        CREATE TABLE IF NOT EXISTS app_kv_state (
          key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);
    }
  }
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;

export function runDatabaseMigrations(db: SqliteDatabase): number {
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

  const row = db.prepare('SELECT MAX(version) as v FROM schema_migrations').get() as
    | { v: number | null }
    | undefined;
  return row?.v ?? 0;
}
