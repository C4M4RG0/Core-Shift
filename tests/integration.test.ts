import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoreDatabase, LATEST_SCHEMA_VERSION } from '@core/storage/database';
import { IPC_INVOKE } from '@shared/constants/ipc-channels';
import {
  CLEANUP_REDIRECT_IDS,
  HARDWARE_TAB_IDS,
  NAV_FOOTER_IDS,
  NAV_GROUPS,
  NAV_ITEMS
} from '../src/renderer/lib/navigation';
import { verifyReleaseDir } from '../scripts/verify-release.mjs';

describe('v0.6.0 — Testes de integração, contratos IPC e verificação de release', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('mantém todas as 24 rotas válidas com IDs únicos e sidebar agrupada por intenção', () => {
    expect(NAV_ITEMS).toHaveLength(24);
    const ids = new Set(NAV_ITEMS.map((item) => item.id));
    expect(ids.size).toBe(24);
    expect(NAV_ITEMS.every((item) => item.available === true)).toBe(true);

    // Visão geral + 3 grupos + rodapé (Restauração, Configurações) + 4 abas internas de Hardware + redirecionamentos da Limpeza cobrem exatamente as 24 rotas
    const coveredIds = [
      'overview',
      ...NAV_GROUPS.flatMap((g) => g.itemIds),
      ...NAV_FOOTER_IDS,
      ...HARDWARE_TAB_IDS,
      ...CLEANUP_REDIRECT_IDS
    ];
    expect(coveredIds).toHaveLength(24);
    expect(new Set(coveredIds)).toEqual(ids);
  });

  it('garante que todos os canais IPC_INVOKE possuem handler em src/main/ipc/register.ts', () => {
    const registerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/main/ipc/register.ts'),
      'utf8'
    );
    const missing: string[] = [];
    for (const key of Object.keys(IPC_INVOKE)) {
      if (!registerSrc.includes(`IPC_INVOKE.${key}`)) {
        missing.push(key);
      }
    }
    expect(missing).toEqual([]);
  });

  it('aplica migrações SQLite v1..v6 de forma idempotente ao reabrir o banco', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coreshift-int-db-'));
    tempDirs.push(dir);
    const dbPath = path.join(dir, 'coreshift.sqlite');

    const db1 = new CoreDatabase(dbPath);
    expect(db1.isAvailable).toBe(true);
    expect(db1.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    db1.close();

    // Reabre o mesmo arquivo — migrações já aplicadas não devem falhar
    const db2 = new CoreDatabase(dbPath);
    expect(db2.isAvailable).toBe(true);
    expect(db2.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    db2.close();
  });

  it('valida integridade de release via SHA256SUMS.txt e detecta arquivo adulterado', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coreshift-release-check-'));
    tempDirs.push(dir);

    const artifactPath = path.join(dir, 'CoreShift-Setup-0.6.0-x64.exe');
    const content = Buffer.from('coreshift-fake-installer-binary-content');
    fs.writeFileSync(artifactPath, content);
    const hash = crypto.createHash('sha256').update(content).digest('hex');
    fs.writeFileSync(path.join(dir, 'SHA256SUMS.txt'), `${hash}  CoreShift-Setup-0.6.0-x64.exe\n`, 'utf8');

    const okRes = verifyReleaseDir(dir);
    expect(okRes.ok).toBe(true);
    expect(okRes.checked).toHaveLength(1);

    // Adultera o artefato — deve falhar
    fs.writeFileSync(artifactPath, Buffer.from('corrupted-binary'));
    const badRes = verifyReleaseDir(dir);
    expect(badRes.ok).toBe(false);
    expect(badRes.errors[0]).toMatch(/Hash divergente/i);
  });
});
