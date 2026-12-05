import { describe, expect, it, vi } from 'vitest';
import { AppsManager, type AppxRemover } from '@core/windows-mgmt/apps-manager';
import type { DebloatQueueState } from '@shared/types/management';

function runBatchAndWait(
  mgr: AppsManager,
  targets: Parameters<AppsManager['startDebloatBatch']>[0]
): Promise<DebloatQueueState> {
  return new Promise((resolve) => {
    mgr.startDebloatBatch(targets, (finalState) => resolve(finalState));
  });
}

describe('Etapa 2B — Remoção seletiva em sequência (usuário atual)', () => {
  it('remove múltiplos pacotes opcionais em sequência e registra orientação de reinstalação', async () => {
    const removedOrder: string[] = [];
    const remover: AppxRemover = vi.fn(async (pkg) => {
      removedOrder.push(pkg);
      return { exitCode: 0, stderr: '' };
    });

    const mgr = new AppsManager(undefined, async () => ({ apps: [] }), undefined, undefined, remover);
    const finalState = await runBatchAndWait(mgr, [
      {
        name: 'Microsoft.BingNews',
        packageFullName: 'Microsoft.BingNews_4.55.0_x64__8wekyb3d8bbwe',
        displayName: 'Microsoft Notícias'
      },
      {
        name: 'Clipchamp.Clipchamp',
        packageFullName: 'Clipchamp.Clipchamp_3.0.0_x64__yxz26nhyzhsrt',
        displayName: 'Microsoft Clipchamp'
      }
    ]);

    expect(finalState.running).toBe(false);
    expect(removedOrder).toEqual([
      'Microsoft.BingNews_4.55.0_x64__8wekyb3d8bbwe',
      'Clipchamp.Clipchamp_3.0.0_x64__yxz26nhyzhsrt'
    ]);
    expect(finalState.items.every((i) => i.status === 'removed')).toBe(true);
    expect(finalState.items[0]?.reinstallGuide).toContain('Microsoft Store');
    expect(finalState.items[1]?.reinstallGuide).toContain('Clipchamp');
  });

  it('revalida e bloqueia pacote protegido na fila sem invocar o removedor', async () => {
    const remover = vi.fn(async () => ({ exitCode: 0, stderr: '' }));
    const mgr = new AppsManager(undefined, async () => ({ apps: [] }), undefined, undefined, remover);

    const finalState = await runBatchAndWait(mgr, [
      {
        name: 'Microsoft.WindowsStore',
        packageFullName: 'Microsoft.WindowsStore_22401.1_x64__8wekyb3d8bbwe',
        displayName: 'Microsoft Store'
      },
      {
        name: 'Microsoft.BingWeather',
        packageFullName: 'Microsoft.BingWeather_4.53_x64__8wekyb3d8bbwe',
        displayName: 'Clima'
      }
    ]);

    expect(remover).toHaveBeenCalledTimes(1);
    expect(remover).toHaveBeenCalledWith('Microsoft.BingWeather_4.53_x64__8wekyb3d8bbwe');
    expect(finalState.items[0]?.status).toBe('blocked-protected');
    expect(finalState.items[1]?.status).toBe('removed');
  });

  it('isola falha parcial em um item e continua os demais pacotes da fila', async () => {
    const remover: AppxRemover = vi.fn(async (pkg) => {
      if (pkg.includes('FailApp')) {
        return { exitCode: 1, stderr: 'Acesso negado ao pacote em uso.' };
      }
      return { exitCode: 0, stderr: '' };
    });

    const mgr = new AppsManager(undefined, async () => ({ apps: [] }), undefined, undefined, remover);
    const finalState = await runBatchAndWait(mgr, [
      {
        name: 'Contoso.FailApp',
        packageFullName: 'Contoso.FailApp_1.0.0_x64__abc123',
        displayName: 'App com Falha'
      },
      {
        name: 'Microsoft.BingNews',
        packageFullName: 'Microsoft.BingNews_4.55.0_x64__8wekyb3d8bbwe',
        displayName: 'Microsoft Notícias'
      }
    ]);

    expect(finalState.items[0]?.status).toBe('failed');
    expect(finalState.items[0]?.message).toContain('Acesso negado');
    expect(finalState.items[1]?.status).toBe('removed');
  });

  it('para após o item atual quando stopDebloatBatchAfterCurrent é solicitado', async () => {
    let releaseFirst!: () => void;
    const firstBlocking = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const remover: AppxRemover = vi.fn(async (pkg) => {
      if (pkg.includes('BingNews')) {
        await firstBlocking;
      }
      return { exitCode: 0, stderr: '' };
    });

    const mgr = new AppsManager(undefined, async () => ({ apps: [] }), undefined, undefined, remover);
    const donePromise = runBatchAndWait(mgr, [
      {
        name: 'Microsoft.BingNews',
        packageFullName: 'Microsoft.BingNews_4.55.0_x64__8wekyb3d8bbwe',
        displayName: 'Microsoft Notícias'
      },
      {
        name: 'Microsoft.BingWeather',
        packageFullName: 'Microsoft.BingWeather_4.53_x64__8wekyb3d8bbwe',
        displayName: 'Clima'
      }
    ]);

    // Tentar iniciar segunda fila concorrente deve falhar
    expect(() =>
      mgr.startDebloatBatch([
        {
          name: 'Clipchamp.Clipchamp',
          packageFullName: 'Clipchamp.Clipchamp_3.0_x64__yxz26nhyzhsrt',
          displayName: 'Clipchamp'
        }
      ])
    ).toThrow(/em andamento/);

    mgr.stopDebloatBatchAfterCurrent();
    releaseFirst();

    const finalState = await donePromise;
    expect(finalState.items[0]?.status).toBe('removed');
    expect(finalState.items[1]?.status).toBe('not-started');
    expect(remover).toHaveBeenCalledTimes(1);
  });
});
