import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { QuarantineManager } from '@core/deep-clean/quarantine-manager';
import { CoreDatabase } from '@core/storage/database';
import { LATEST_SCHEMA_VERSION, MIGRATIONS } from '@core/storage/migrations';
import { SettingsStore } from '@core/storage/settings';
import { ALL_EVENT_CHANNELS, ALL_INVOKE_CHANNELS } from '@shared/constants/ipc-channels';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('v3.0.0 Etapa 8 — Prova final: matriz IPC, migração v2.1.3 → v3.0.0 e contratos globais', () => {
  it('docs/TEST-MATRIX.md cobre 100% dos canais de IPC_INVOKE e IPC_EVENTS (falha se qualquer canal ficar fora)', () => {
    const matrixPath = resolve('docs/TEST-MATRIX.md');
    expect(existsSync(matrixPath)).toBe(true);
    const content = readFileSync(matrixPath, 'utf8');

    const allChannels = [...ALL_INVOKE_CHANNELS, ...ALL_EVENT_CHANNELS];
    expect(allChannels.length).toBeGreaterThanOrEqual(170);

    const missing: string[] = [];
    for (const channel of allChannels) {
      const rowRx = new RegExp(`^\\|\\s*\`${channel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\`\\s*\\|`, 'm');
      if (!rowRx.test(content)) {
        missing.push(channel);
      }
    }

    expect(missing).toEqual([]);
  });

  it('migra um banco SQLite v2.1.3 (schema v12) e settings.json para v3.0.0 (schema v13) preservando e restaurando todos os dados', async () => {
    const dir = makeTempDir('coreshift-e8-migrate-');
    const dbPath = join(dir, 'coreshift-v213.sqlite');
    const settingsPath = join(dir, 'settings.json');
    const quarantineDir = join(dir, 'quarantine');
    const originalFile = join(dir, 'restaurar-v213.txt');

    // 1. Cria banco exatamente no schema v12 (v2.1.3) aplicando apenas migrações <= 12
    const legacyDb = new DatabaseSync(dbPath);
    legacyDb.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      );
    `);
    for (const m of MIGRATIONS.filter((x) => x.version <= 12)) {
      m.up(legacyDb);
      legacyDb
        .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(m.version, m.name, Date.now() - 86_400_000);
    }

    // Popula dados fictícios de v2.1.3
    const snapPayload = {
      schemaVersion: 1,
      createdAt: Date.now() - 86_400_000,
      label: 'Snapshot v2.1.3 local',
      sourceProfile: 'balanced',
      items: []
    };
    const snapJson = JSON.stringify(snapPayload);
    const snapSha = createHash('sha256').update(snapJson, 'utf8').digest('hex');
    legacyDb
      .prepare('INSERT INTO snapshots (id, created_at, label, payload_json, sha256) VALUES (?, ?, ?, ?, ?)')
      .run('snap-v213-1', snapPayload.createdAt, snapPayload.label, snapJson, snapSha);

    legacyDb
      .prepare(
        `INSERT INTO game_profiles (game_id, game_name, platform, executable_path, gpu_preference, preferred_power_plan_guid, notes, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run('steam:999', 'Jogo Legado', 'steam', 'C:\\Jogos\\legado.exe', 'high-performance', null, 'v2.1.3', Date.now());

    legacyDb
      .prepare(
        `INSERT INTO maintenance_runs (id, run_id, op_id, title, command, target_drive, volume_id_short, is_admin, status, exit_code, termination_reason, duration_ms, summary, error, started_at, finished_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'maint-v213-1',
        'run-v213-1',
        'sfc',
        'SFC /scannow',
        'sfc /scannow',
        'C:',
        'VOL1',
        1,
        'completed',
        0,
        'completed',
        1200,
        'OK',
        null,
        Date.now() - 10_000,
        Date.now() - 8_800
      );

    // Arquivo de quarentena gravado na v2.1.3
    const qFileContent = 'dados-importantes-v213';
    const qFileSha = createHash('sha256').update(qFileContent, 'utf8').digest('hex');
    const qBinPath = join(quarantineDir, 'q-v213-1.qbin');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(quarantineDir, { recursive: true });
    writeFileSync(qBinPath, qFileContent, 'utf8');

    legacyDb
      .prepare(
        `INSERT INTO deep_clean_quarantine (id, plan_id, rule_id, original_path, quarantine_path, file_name, size_bytes, sha256, created_at, expires_at, restored_at, purged_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`
      )
      .run(
        'q-v213-1',
        'plan-v213',
        'rule-temp',
        originalFile,
        qBinPath,
        'restaurar-v213.txt',
        Buffer.byteLength(qFileContent, 'utf8'),
        qFileSha,
        Date.now() - 50_000,
        Date.now() + 30 * 86_400_000
      );

    legacyDb.close();

    // Configurações v2.1.3
    writeFileSync(
      settingsPath,
      JSON.stringify({
        schemaVersion: 1,
        language: 'pt-BR',
        theme: 'light',
        closeToTray: false,
        reducedMotion: true
      }),
      'utf8'
    );

    // 2. Abre com v3.0.0: migra automaticamente para schema v13 e preserva 100% dos dados
    const v3Db = new CoreDatabase(dbPath);
    expect(v3Db.isAvailable).toBe(true);
    expect(v3Db.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    expect(v3Db.listSnapshotsRaw(10).some((s) => s.id === 'snap-v213-1')).toBe(true);
    expect(v3Db.listGameProfiles().some((g) => g.gameId === 'steam:999')).toBe(true);
    expect(v3Db.listMaintenanceRuns(10).some((r) => r.id === 'maint-v213-1')).toBe(true);

    // Tabela nova v13 (`app_kv_state`) funciona normalmente após migração
    v3Db.setKvState('migration.test', { ok: true });
    expect(v3Db.getKvState<{ ok: boolean }>('migration.test')?.ok).toBe(true);

    // Item de quarentena v2.1.3 restaura com integridade SHA-256 na v3.0.0!
    const qm = new QuarantineManager(v3Db, quarantineDir);
    const restored = await qm.restoreItem('q-v213-1', false);
    expect(restored.restored).toBe(true);
    expect(readFileSync(originalFile, 'utf8')).toBe(qFileContent);

    // Configurações v2.1.3 carregam sem perder preferências
    const settings = new SettingsStore(settingsPath);
    expect(settings.get().theme).toBe('light');
    expect(settings.get().closeToTray).toBe(false);
    expect(settings.get().reducedMotion).toBe(true);

    v3Db.close();
  });

  it('valida requisitos de janela mínima (1000x680), temas escuro/claro e movimento reduzido', () => {
    const mainWinSrc = readFileSync(resolve('src/main/windows/main-window.ts'), 'utf8');
    expect(mainWinSrc).toMatch(/minWidth:\s*1000/);
    expect(mainWinSrc).toMatch(/minHeight:\s*680/);

    const cssSrc = readFileSync(resolve('src/renderer/styles/index.css'), 'utf8');
    expect(cssSrc).toContain("[data-theme='dark']");
    expect(cssSrc).toContain("[data-theme='light']");
    expect(cssSrc).toContain('--bg-base');
    expect(cssSrc).toContain('--text-primary');
    expect(cssSrc).toContain('.cs-focus-ring:focus-visible');
    expect(cssSrc).toContain("[data-reduced-motion='true']");

    const statusDoc = readFileSync(resolve('docs/PROJECT-STATUS.md'), 'utf8');
    expect(statusDoc).toMatch(/Pendente de validação em VM/i);
  });
});
