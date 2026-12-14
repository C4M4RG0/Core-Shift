import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BackupService } from '@core/backup/backup-service';
import { CoreDatabase } from '@core/storage/database';
import {
  filterAndPaginateSnapshots,
  formatRevertedCountPhrase,
  formatSnapshotDayLabel,
  formatSnapshotDisplayTitle
} from '@renderer/lib/snapshot-list';

describe('v2.0.3 Etapa 4 — Rótulos normalizados, lista agrupada/paginada e estabilidade do layout', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('normaliza rótulos legados na exibição sem alterar o payload protegido por SHA-256 (mantém Íntegro)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coreshift-e4-'));
    tempDirs.push(dir);
    const db = new CoreDatabase(path.join(dir, 'test.db'));
    const backup = new BackupService(db);

    const legacyAuto = backup.createSnapshot(
      'Backup automático antes de aplicar 1 otimização(ões)',
      null,
      [
        {
          optimizationId: 'opt.1',
          optimizationName: 'Otimização 1',
          revertedAt: null,
          changes: []
        }
      ]
    );

    const legacyProfile = backup.createSnapshot('Perfil Gaming (1 otimizações)', 'Gaming', [
      {
        optimizationId: 'opt.2',
        optimizationName: 'Otimização 2',
        revertedAt: null,
        changes: []
      }
    ]);

    const list = backup.listSnapshots(10);
    const sAuto = list.find((s) => s.id === legacyAuto.id)!;
    const sProf = list.find((s) => s.id === legacyProfile.id)!;

    // Integridade SHA-256 intacta ("Íntegro")
    expect(sAuto.integrityOk).toBe(true);
    expect(sProf.integrityOk).toBe(true);

    // Exibição normalizada com plural correto
    expect(formatSnapshotDisplayTitle(sAuto).title).toBe('Backup automático (1 otimização)');
    expect(formatSnapshotDisplayTitle(sAuto).rawLabel).toBe(
      'Backup automático antes de aplicar 1 otimização(ões)'
    );
    expect(formatSnapshotDisplayTitle(sProf).title).toBe('Perfil Gaming (1 otimização)');

    // Rótulo de perfil legado sem sourceProfile preenchido
    expect(
      formatSnapshotDisplayTitle({
        label: 'Perfil Produtividade (1 otimizações)',
        optimizationCount: 1,
        sourceProfile: null
      }).title
    ).toBe('Perfil Produtividade (1 otimização)');

    db.close();
  });

  it('formata contagens de reversão como frases naturais pt-BR', () => {
    expect(formatRevertedCountPhrase(0, 3)).toBe('Nenhuma revertida');
    expect(formatRevertedCountPhrase(1, 3)).toBe('1 de 3 revertida');
    expect(formatRevertedCountPhrase(2, 3)).toBe('2 de 3 revertidas');
    expect(formatRevertedCountPhrase(3, 3)).toBe('Todas revertidas');
    expect(formatRevertedCountPhrase(1, 1)).toBe('Todas revertidas');
  });

  it('agrupa snapshots por dia (Hoje, Ontem, data), pagina em 10 e filtra somente ativos', () => {
    const baseNow = new Date(2026, 11, 14, 15, 0, 0).getTime(); // 14/12/2026 15:00
    const yesterday = new Date(2026, 11, 13, 18, 0, 0).getTime(); // 13/12/2026 18:00
    const older = new Date(2026, 11, 10, 10, 0, 0).getTime(); // 10/12/2026 10:00

    expect(formatSnapshotDayLabel(baseNow - 60_000, baseNow)).toBe('Hoje');
    expect(formatSnapshotDayLabel(yesterday, baseNow)).toBe('Ontem');
    expect(formatSnapshotDayLabel(older, baseNow)).toBe('10/12/2026');

    const snaps = Array.from({ length: 15 }, (_, idx) => ({
      id: `snap-${idx + 1}`,
      createdAt: idx < 5 ? baseNow - idx * 600_000 : idx < 10 ? yesterday - idx * 600_000 : older - idx * 600_000,
      optimizationCount: 2,
      revertedCount: idx % 3 === 0 ? 2 : 0 // 5 totalmente revertidos, 10 com itens ativos
    }));

    // Paginação inicial de 10
    const page1 = filterAndPaginateSnapshots(snaps, {
      onlyActive: false,
      visibleCount: 10,
      nowMs: baseNow
    });
    expect(page1.totalFiltered).toBe(15);
    expect(page1.visibleItems).toHaveLength(10);
    expect(page1.remainingCount).toBe(5);
    expect(page1.groups.map((g) => g.label)).toEqual(['Hoje', 'Ontem']);
    expect(page1.groups[0]?.items).toHaveLength(5);
    expect(page1.groups[1]?.items).toHaveLength(5);

    // Após "Mostrar mais" -> todos os 15 em 3 grupos (Hoje, Ontem, 10/12/2026)
    const page2 = filterAndPaginateSnapshots(snaps, {
      onlyActive: false,
      visibleCount: 20,
      nowMs: baseNow
    });
    expect(page2.visibleItems).toHaveLength(15);
    expect(page2.remainingCount).toBe(0);
    expect(page2.groups.map((g) => g.label)).toEqual(['Hoje', 'Ontem', '10/12/2026']);

    // Filtro "Somente com itens ativos"
    const onlyActiveRes = filterAndPaginateSnapshots(snaps, {
      onlyActive: true,
      visibleCount: 10,
      nowMs: baseNow
    });
    expect(onlyActiveRes.totalFiltered).toBe(10);
    expect(onlyActiveRes.visibleItems.every((s) => s.revertedCount < s.optimizationCount)).toBe(true);
  });

  it('auditoria estática: OptimizationsPage usa pluralPt no rótulo de perfil e HistoryPage usa Íntegro, Mais ações e botão giz apenas na linha aberta', () => {
    const optSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/renderer/pages/OptimizationsPage.tsx'),
      'utf8'
    );
    expect(optSrc).not.toContain('(${ids.length} otimizações)');
    expect(optSrc).toContain("pluralPt(ids.length, 'otimização', 'otimizações')");

    const histSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/renderer/pages/HistoryPage.tsx'),
      'utf8'
    );
    expect(histSrc).toContain("'Íntegro'");
    expect(histSrc).not.toContain("'SHA-256 OK'");
    expect(histSrc).toContain('Somente com itens ativos');
    expect(histSrc).toContain('Mais ações');
    expect(histSrc).toContain("variant={isOpen ? 'primary' : 'secondary'}");
    expect(histSrc).toContain('Mostrar mais');
  });
});
