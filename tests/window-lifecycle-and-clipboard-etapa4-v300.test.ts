import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  dialog: { showMessageBoxSync: vi.fn() },
  clipboard: { writeText: vi.fn() }
}));

import { IPC_INVOKE } from '@shared/constants/ipc-channels';
import * as schemas from '@shared/schemas/ipc';

describe('v3.0.0 Etapa 4 — Fechar, reabrir, operações ativas e copiar texto', () => {
  it('fechar com bandeja desativada encerra o app; reabrir pela bandeja ou segunda instância recria janela destruída', async () => {
    const mod = await import('@main/windows/window-lifecycle');

    // Com closeToTray desligado, fechar a última janela DEVE encerrar o app
    expect(mod.shouldQuitOnAllWindowsClosed(false, false)).toBe(true);
    // Com closeToTray ligado e sem quit explícito, mantém processo ativo
    expect(mod.shouldQuitOnAllWindowsClosed(false, true)).toBe(false);
    // Com quit explícito, sempre encerra
    expect(mod.shouldQuitOnAllWindowsClosed(true, true)).toBe(true);

    // Reabrir quando janela foi destruída recria, exibe e foca
    let createdCount = 0;
    const fakeWin = {
      isDestroyed: () => false,
      isMinimized: () => false,
      restore: vi.fn(),
      show: vi.fn(),
      focus: vi.fn()
    };
    const destroyedWin = {
      isDestroyed: () => true,
      isMinimized: () => false,
      restore: vi.fn(),
      show: vi.fn(),
      focus: vi.fn()
    };

    const result = mod.ensureMainWindowVisible({
      getWindow: () => destroyedWin as unknown as Electron.BrowserWindow,
      createWindow: () => {
        createdCount += 1;
        return fakeWin as unknown as Electron.BrowserWindow;
      }
    });

    expect(createdCount).toBe(1);
    expect(result).toBe(fakeWin);
    expect(fakeWin.show).toHaveBeenCalledTimes(1);
    expect(fakeWin.focus).toHaveBeenCalledTimes(1);
  });

  it('registro central de operações ativas avisa ao fechar para cada tipo de operação sem prometer continuação', async () => {
    const regMod = await import('@main/windows/active-operations');
    const guardMod = await import('@main/windows/close-guard');

    const registry = new regMod.ActiveOperationsRegistry();
    const opLabels = [
      'Manutenção do sistema',
      'Instalação de drivers',
      'Instalação de driver de vídeo',
      'Instalação de programas essenciais',
      'Atualização de aplicativos',
      'Remoção de aplicativos (Debloat)',
      'Restauração do Debloat',
      'Limpeza profunda / Quarentena',
      'Remoção de arquivos duplicados'
    ];

    for (const label of opLabels) {
      let running = true;
      registry.registerProvider(label, () => (running ? label : null));
      const showBox = vi.fn().mockReturnValue(0);
      const allowed = guardMod.confirmCloseDuringActiveOperations(
        null,
        () => registry.getActiveOperations(),
        showBox
      );
      expect(allowed, `deveria bloquear fechamento para: ${label}`).toBe(false);
      const opts = showBox.mock.calls[0]?.[0] as { detail?: string; message?: string };
      expect(`${opts.message ?? ''} ${opts.detail ?? ''}`).toContain(label);
      expect(opts.detail).not.toMatch(/não interrompe/i);
      expect(opts.detail).toMatch(/aguardar|esperar/i);
      running = false;
    }

    // Sem operações ativas: permite fechar sem abrir diálogo
    const showBoxIdle = vi.fn();
    expect(
      guardMod.confirmCloseDuringActiveOperations(null, () => registry.getActiveOperations(), showBoxIdle)
    ).toBe(true);
    expect(showBoxIdle).not.toHaveBeenCalled();
  });

  it('canal IPC clipboard:write-text validado com Zod, helper unificado funciona mesmo com NotAllowedError e todas as 7 telas usam o helper', async () => {
    expect((IPC_INVOKE as Record<string, string>).clipboardWriteText).toBe('clipboard:write-text');
    const schema = (schemas as Record<string, unknown>).clipboardWriteTextArgsSchema as {
      safeParse: (v: unknown) => { success: boolean };
    };
    expect(schema).toBeDefined();
    expect(schema.safeParse({ text: 'chkdsk C: /f' }).success).toBe(true);
    expect(schema.safeParse({ text: '' }).success).toBe(false);
    expect(schema.safeParse({ text: 'a'.repeat(1_048_577) }).success).toBe(false);
    expect(schema.safeParse({ text: 'ok', extra: true }).success).toBe(false);

    // Simula política real negando navigator.clipboard (NotAllowedError) mas IPC app.copyText funcionando
    const copyTextMock = vi.fn(async () => ({ copied: true }));
    const origWindow = (globalThis as { window?: unknown }).window;
    const origNav = (globalThis as { navigator?: unknown }).navigator;
    try {
      (globalThis as { window?: unknown }).window = {
        coreshift: { app: { copyText: copyTextMock } }
      };
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          clipboard: {
            writeText: vi.fn(async () => {
              throw new DOMException('Write permission denied', 'NotAllowedError');
            })
          }
        }
      });

      const clipMod = await import('@renderer/lib/clipboard');
      const res = await clipMod.copyTextToClipboard('chkdsk C: /f');
      expect(res.ok).toBe(true);
      expect(copyTextMock).toHaveBeenCalledWith('chkdsk C: /f');
    } finally {
      (globalThis as { window?: unknown }).window = origWindow;
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
    }

    // Todos os 6 arquivos com os 7 usos de copiar usam copyTextToClipboard (zero chamadas diretas a navigator.clipboard)
    const files = [
      'src/renderer/components/history/SnapshotValuePrimitives.tsx',
      'src/renderer/components/AppListItemCard.tsx',
      'src/renderer/components/SystemMaintenanceTab.tsx',
      'src/renderer/pages/DiagnosticsPage.tsx',
      'src/renderer/pages/HistoryPage.tsx',
      'src/renderer/pages/SupportBundleTab.tsx'
    ];
    for (const rel of files) {
      const content = readFileSync(resolve(process.cwd(), rel), 'utf8');
      expect(content, `${rel} ainda usa navigator.clipboard diretamente`).not.toContain('navigator.clipboard');
      expect(content, `${rel} deve usar copyTextToClipboard`).toContain('copyTextToClipboard');
    }
  });
});
