import { describe, expect, it } from 'vitest';
import { BackupService } from '@core/backup/backup-service';
import { OptimizationEngine } from '@core/optimization-engine/engine';
import type { RegistryReader } from '@core/optimization-engine/registry-reader';
import type { RegistryWriter, RegistryWriteResult } from '@core/optimization-engine/registry-writer';
import { CoreDatabase } from '@core/storage/database';
import { OPTIMIZATION_CATALOG } from '@optimizations/catalog';
import { OPTIMIZATION_PROFILES } from '@optimizations/profiles';
import type { RegistryData, RegistryHive, RegistryReadResult, SystemContext } from '@shared/types/optimization';

/** Registro 100% em memória para testes seguros sem tocar no Windows real. */
class InMemoryRegistry implements RegistryReader, RegistryWriter {
  private readonly map = new Map<string, RegistryReadResult>();
  public failOnName: string | null = null;

  private k(hive: RegistryHive, key: string, name: string): string {
    return `${hive}\\${key}\\${name}`.toLowerCase();
  }

  seed(hive: RegistryHive, key: string, name: string, type: 'REG_DWORD' | 'REG_SZ', value: RegistryData): void {
    this.map.set(this.k(hive, key, name), { exists: true, type, value });
  }

  async read(hive: RegistryHive, key: string, name: string): Promise<RegistryReadResult> {
    return this.map.get(this.k(hive, key, name)) ?? { exists: false, type: null, value: null };
  }

  async write(
    hive: RegistryHive,
    key: string,
    name: string,
    valueType: 'REG_DWORD' | 'REG_SZ',
    value: RegistryData
  ): Promise<RegistryWriteResult> {
    if (this.failOnName && name === this.failOnName) {
      return { ok: false, error: 'Falha simulada de escrita' };
    }
    this.map.set(this.k(hive, key, name), { exists: true, type: valueType, value });
    return { ok: true };
  }

  async deleteValue(hive: RegistryHive, key: string, name: string): Promise<RegistryWriteResult> {
    this.map.delete(this.k(hive, key, name));
    return { ok: true };
  }
}

const WIN11_USER_CTX: SystemContext = {
  build: 26300,
  isWindows11: true,
  editionId: 'Professional',
  chassis: 'desktop',
  gpuVendors: ['AMD'],
  userIsAdmin: false
};

describe('v0.2.0 — Backup, Snapshots, Aplicação Verificada, Rollback e Perfis', () => {
  it('cria snapshot SHA-256 antes de aplicar, verifica pós-escrita e reverte individualmente e em lote', async () => {
    const db = new CoreDatabase(':memory:');
    const backup = new BackupService(db);
    const reg = new InMemoryRegistry();

    // Valor existente antes (estratégia: restore-value)
    reg.seed(
      'HKCU',
      'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
      'EnableTransparency',
      'REG_DWORD',
      1
    );
    // DisableSearchBoxSuggestions não existe antes (estratégia: delete-value)

    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reg, { allowApply: true, writer: reg });

    const applyRep = await engine.apply(
      ['windows.visual.transparency', 'windows.search.disable-web-suggestions'],
      WIN11_USER_CTX,
      backup,
      { label: 'Teste v0.2.0' }
    );

    expect(applyRep.snapshotId).not.toBeNull();
    expect(applyRep.summary.applied).toBe(2);
    expect(applyRep.summary.failed).toBe(0);

    // Verifica que os valores foram aplicados
    const afterTransp = await reg.read(
      'HKCU',
      'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
      'EnableTransparency'
    );
    expect(afterTransp.value).toBe(0);
    const afterBing = await reg.read(
      'HKCU',
      'SOFTWARE\\Policies\\Microsoft\\Windows\\Explorer',
      'DisableSearchBoxSuggestions'
    );
    expect(afterBing.exists).toBe(true);
    expect(afterBing.value).toBe(1);

    // Reversão individual da transparência -> deve voltar para 1
    const rev1 = await engine.revertSnapshot(applyRep.snapshotId!, backup, 'windows.visual.transparency');
    expect(rev1.summary.reverted).toBe(1);
    expect(
      (await reg.read('HKCU', 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', 'EnableTransparency'))
        .value
    ).toBe(1);

    // Restauração do restante do lote -> deve remover DisableSearchBoxSuggestions
    const rev2 = await engine.revertSnapshot(applyRep.snapshotId!, backup);
    expect(rev2.summary.reverted).toBe(1);
    expect(rev2.summary.skipped).toBe(1); // transparência já revertida
    expect(
      (await reg.read('HKCU', 'SOFTWARE\\Policies\\Microsoft\\Windows\\Explorer', 'DisableSearchBoxSuggestions')).exists
    ).toBe(false);

    db.close();
  });

  it('executa rollback automático em falha parcial dentro de uma otimização multi-chave', async () => {
    const db = new CoreDatabase(':memory:');
    const backup = new BackupService(db);
    const reg = new InMemoryRegistry();

    reg.seed(
      'HKCU',
      'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager',
      'SubscribedContent-338388Enabled',
      'REG_DWORD',
      1
    );
    reg.seed(
      'HKCU',
      'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager',
      'SystemPaneSuggestionsEnabled',
      'REG_DWORD',
      1
    );
    // Força erro na 2ª entrada da otimização
    reg.failOnName = 'SystemPaneSuggestionsEnabled';

    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reg, { allowApply: true, writer: reg });
    const rep = await engine.apply(['windows.suggestions.start-menu'], WIN11_USER_CTX, backup);

    expect(rep.summary.applied).toBe(0);
    expect(rep.summary.rolledBack).toBe(1);
    // A 1ª entrada gravada deve ter voltado para 1 após o rollback automático!
    const firstKey = await reg.read(
      'HKCU',
      'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager',
      'SubscribedContent-338388Enabled'
    );
    expect(firstKey.value).toBe(1);
    db.close();
  });

  it('detecta alterações externas comparando snapshot com o estado atual e valida SHA-256 na importação', async () => {
    const db = new CoreDatabase(':memory:');
    const backup = new BackupService(db);
    const reg = new InMemoryRegistry();
    reg.seed(
      'HKCU',
      'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
      'EnableTransparency',
      'REG_DWORD',
      1
    );

    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reg, { allowApply: true, writer: reg });
    const rep = await engine.apply(['windows.visual.transparency'], WIN11_USER_CTX, backup);

    // Simula alteração externa para valor inesperado (2)
    await reg.write(
      'HKCU',
      'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
      'EnableTransparency',
      'REG_DWORD',
      2
    );

    const cmp = await backup.compareWithCurrent(rep.snapshotId!, reg);
    expect(cmp.counts.externallyModified).toBe(1);

    // Exportação e importação validada
    const exported = backup.exportSnapshotJson(rep.snapshotId!);
    const imported = backup.importSnapshotJson(exported);
    expect(imported.integrityOk).toBe(true);

    // Adulteração no JSON deve falhar na verificação SHA-256
    const tampered = exported.replace('EnableTransparency', 'TamperedKey');
    expect(() => backup.importSnapshotJson(tampered)).toThrow(/SHA-256/i);

    db.close();
  });

  it('bloqueia itens que exigem admin quando usuário não é administrador e valida IDs dos perfis', async () => {
    const reg = new InMemoryRegistry();
    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reg, { allowApply: true, writer: reg });

    const sim = await engine.simulate(['windows.privacy.activity-history'], WIN11_USER_CTX);
    expect(sim.items[0]?.willApply).toBe(false);
    expect(sim.items[0]?.blockedBy).toContain('REQUIRES_ADMIN');

    const catalogIds = new Set(OPTIMIZATION_CATALOG.map((o) => o.id));
    for (const profile of OPTIMIZATION_PROFILES) {
      for (const id of profile.optimizationIds) {
        expect(catalogIds.has(id), `Perfil ${profile.id} referencia ID inexistente: ${id}`).toBe(true);
      }
    }
  });
});
