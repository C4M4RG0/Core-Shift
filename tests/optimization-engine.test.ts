import { describe, expect, it } from 'vitest';
import { OptimizationEngine } from '@core/optimization-engine/engine';
import { parseRegQueryOutput, type RegistryReader } from '@core/optimization-engine/registry-reader';
import { OPTIMIZATION_CATALOG } from '@optimizations/catalog';
import { optimizationIdSchema } from '@shared/schemas/ipc';
import type { OptimizationDefinition, RegistryHive, RegistryReadResult, SystemContext } from '@shared/types/optimization';

class FakeRegistryReader implements RegistryReader {
  private readonly store = new Map<string, RegistryReadResult>();

  set(hive: RegistryHive, key: string, name: string, result: RegistryReadResult): void {
    this.store.set(`${hive}\\${key}\\${name}`.toLowerCase(), result);
  }

  async read(hive: RegistryHive, key: string, name: string): Promise<RegistryReadResult> {
    return (
      this.store.get(`${hive}\\${key}\\${name}`.toLowerCase()) ?? {
        exists: false,
        type: null,
        value: null
      }
    );
  }
}

const WIN11_CTX: SystemContext = {
  build: 26100,
  isWindows11: true,
  editionId: 'Professional',
  chassis: 'desktop',
  gpuVendors: ['NVIDIA'],
  userIsAdmin: false
};

describe('Motor de Otimização e Simulação', () => {
  it('valida integridade do catálogo inicial', () => {
    expect(OPTIMIZATION_CATALOG.length).toBeGreaterThanOrEqual(10);
    const ids = new Set<string>();
    for (const item of OPTIMIZATION_CATALOG) {
      expect(optimizationIdSchema.safeParse(item.id).success, `ID inválido: ${item.id}`).toBe(true);
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);
      expect(item.evidence.length).toBeGreaterThan(0);
      expect(item.changes.length).toBeGreaterThan(0);
    }
  });

  it('interpreta saída do reg.exe query corretamente', () => {
    const out = [
      '',
      'HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
      '    EnableTransparency    REG_DWORD    0x1',
      ''
    ].join('\r\n');

    expect(parseRegQueryOutput(out, 'EnableTransparency')).toEqual({
      exists: true,
      type: 'REG_DWORD',
      value: 1
    });

    const szOut = '    MinAnimate    REG_SZ    0\r\n';
    expect(parseRegQueryOutput(szOut, 'MinAnimate')).toEqual({
      exists: true,
      type: 'REG_SZ',
      value: '0'
    });
  });

  it('detecta estados applied, not-applied, partial e incompatible', async () => {
    const reg = new FakeRegistryReader();
    reg.set(
      'HKCU',
      'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
      'EnableTransparency',
      { exists: true, type: 'REG_DWORD', value: 0 }
    );
    reg.set(
      'HKCU',
      'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager',
      'SubscribedContent-338388Enabled',
      { exists: true, type: 'REG_DWORD', value: 0 }
    );
    reg.set(
      'HKCU',
      'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager',
      'SystemPaneSuggestionsEnabled',
      { exists: true, type: 'REG_DWORD', value: 1 }
    );

    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reg);

    const applied = await engine.detect('windows.visual.transparency', WIN11_CTX);
    expect(applied.state).toBe('applied');

    const partial = await engine.detect('windows.suggestions.start-menu', WIN11_CTX);
    expect(partial.state).toBe('partial');

    const notApplied = await engine.detect('windows.privacy.advertising-id', WIN11_CTX);
    expect(notApplied.state).toBe('not-applied');

    const oldBuildCtx: SystemContext = { ...WIN11_CTX, build: 17763, isWindows11: false };
    const incompatible = await engine.detect('windows.visual.transparency', oldBuildCtx);
    expect(incompatible.state).toBe('incompatible');
    expect(incompatible.compatibility[0]?.code).toBe('BUILD_TOO_OLD');
  });

  it('simula alterações com estratégias de reversão, bloqueios e conflitos', async () => {
    const reg = new FakeRegistryReader();
    // Já aplicada
    reg.set(
      'HKCU',
      'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
      'EnableTransparency',
      { exists: true, type: 'REG_DWORD', value: 0 }
    );
    // Existe com valor diferente -> restore-value
    reg.set(
      'HKCU',
      'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo',
      'Enabled',
      { exists: true, type: 'REG_DWORD', value: 1 }
    );
    // DisableSearchBoxSuggestions não existe -> delete-value

    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reg);
    const plan = await engine.simulate(
      [
        'windows.visual.transparency',
        'windows.privacy.advertising-id',
        'windows.search.disable-web-suggestions',
        'windows.gaming.hags-check'
      ],
      WIN11_CTX
    );

    expect(plan.applyAvailable).toBe(false);
    expect(plan.summary.total).toBe(4);
    expect(plan.summary.willApply).toBe(2);
    expect(plan.summary.skipped).toBe(2);
    expect(plan.summary.highestRisk).toBe('moderate');
    expect(plan.summary.restart).toBe('explorer');

    const transparency = plan.items.find((i) => i.id === 'windows.visual.transparency')!;
    expect(transparency.willApply).toBe(false);
    expect(transparency.blockedBy).toContain('ALREADY_APPLIED');

    const adId = plan.items.find((i) => i.id === 'windows.privacy.advertising-id')!;
    expect(adId.willApply).toBe(true);
    expect(adId.changes[0]?.revertStrategy).toBe('restore-value');

    const bing = plan.items.find((i) => i.id === 'windows.search.disable-web-suggestions')!;
    expect(bing.willApply).toBe(true);
    expect(bing.changes[0]?.revertStrategy).toBe('delete-value');

    const hags = plan.items.find((i) => i.id === 'windows.gaming.hags-check')!;
    expect(hags.willApply).toBe(false);
    expect(hags.blockedBy).toContain('DETECT_ONLY');
  });

  it('detecta conflitos entre otimizações selecionadas', async () => {
    const custom: OptimizationDefinition[] = [
      {
        ...OPTIMIZATION_CATALOG[0]!,
        id: 'test.opt.a',
        conflicts: ['test.opt.b']
      },
      {
        ...OPTIMIZATION_CATALOG[0]!,
        id: 'test.opt.b',
        conflicts: ['test.opt.a']
      }
    ];
    const engine = new OptimizationEngine(custom, new FakeRegistryReader());
    const plan = await engine.simulate(['test.opt.a', 'test.opt.b'], WIN11_CTX);
    expect(plan.summary.willApply).toBe(0);
    expect(plan.items.every((i) => i.blockedBy.includes('CONFLICT'))).toBe(true);
  });

  it('bloqueia aplicação real quando allowApply não está habilitado', async () => {
    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, new FakeRegistryReader());
    await expect(
      engine.apply(['windows.visual.transparency'], WIN11_CTX, null as never)
    ).rejects.toThrow(/APPLY_DISABLED/);
  });
});
