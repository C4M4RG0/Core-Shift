import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const mockShowOpenDialog = vi.fn();
vi.mock('electron', () => ({
  app: { getPath: () => 'C:\\Temp', getVersion: () => '2.1.1' },
  dialog: {
    showOpenDialog: (...args: unknown[]) => mockShowOpenDialog(...args),
    showSaveDialog: vi.fn()
  }
}));

import {
  exportStorageAnalysisDialog,
  pickDuplicatesFolderDialog,
  pickStorageRootDialog
} from '@main/ipc/handlers/dialogs';
import type { IpcDeps } from '@main/ipc/handlers/types';
import {
  mergeDuplicateExcluded,
  mergeDuplicateRoots,
  normalizeFolderKey
} from '@shared/lib/duplicate-folders';
import type {
  PickDuplicatesFolderResult,
  PickStorageRootResult,
  SaveFileDialogResult
} from '@shared/types/dialogs';
import type { CoreShiftApi } from '../src/preload/index';

type AssertEqual<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : never;

describe('v2.1.1 Etapa 1 — Diálogo de pastas em Arquivos duplicados e contrato IPC', () => {
  it('contrato main <-> preload: tipos de retorno dos diálogos são idênticos em tempo de compilação e execução', async () => {
    // Verificação estática de igualdade exata de tipos entre main (dialogs.ts), shared e preload
    const _dupMatch: AssertEqual<
      Awaited<ReturnType<typeof pickDuplicatesFolderDialog>>,
      Awaited<ReturnType<CoreShiftApi['duplicates']['pickFolder']>>
    > = true;
    const _dupShared: AssertEqual<
      Awaited<ReturnType<typeof pickDuplicatesFolderDialog>>,
      PickDuplicatesFolderResult
    > = true;
    const _storageMatch: AssertEqual<
      Awaited<ReturnType<typeof pickStorageRootDialog>>,
      Awaited<ReturnType<CoreShiftApi['deepClean']['pickStorageRoot']>>
    > = true;
    const _storageShared: AssertEqual<
      Awaited<ReturnType<typeof pickStorageRootDialog>>,
      PickStorageRootResult
    > = true;
    const _exportMatch: AssertEqual<
      Awaited<ReturnType<typeof exportStorageAnalysisDialog>>,
      Awaited<ReturnType<CoreShiftApi['deepClean']['exportStorageAnalysis']>>
    > = true;
    const _exportShared: AssertEqual<
      Awaited<ReturnType<typeof exportStorageAnalysisDialog>>,
      SaveFileDialogResult
    > = true;
    expect(_dupMatch && _dupShared && _storageMatch && _storageShared && _exportMatch && _exportShared).toBe(true);

    // Verifica que register.ts usa pickDuplicatesFolderDialog e preload usa PickDuplicatesFolderResult
    const registerSrc = readFileSync(resolve(process.cwd(), 'src/main/ipc/register.ts'), 'utf8');
    const preloadSrc = readFileSync(resolve(process.cwd(), 'src/preload/index.ts'), 'utf8');
    expect(registerSrc).toContain('pickDuplicatesFolderDialog(deps)');
    expect(preloadSrc).toContain('PickDuplicatesFolderResult');

    // Testa o handler com diálogo simulado (multi-seleção + cancelamento)
    const capturedOpts: Electron.OpenDialogOptions[] = [];
    const fakeDeps = { getMainWindow: () => null } as unknown as IpcDeps;

    const okRes = await pickDuplicatesFolderDialog(fakeDeps, async (opts) => {
      capturedOpts.push(opts);
      return { canceled: false, filePaths: ['D:\\Fotos', 'E:\\Backup\\Fotos'] };
    });

    expect(capturedOpts[0]?.title).toBe('Selecionar pasta para procurar arquivos duplicados');
    expect(capturedOpts[0]?.properties).toEqual(['openDirectory', 'multiSelections']);
    expect(okRes).toEqual({ selected: true, paths: ['D:\\Fotos', 'E:\\Backup\\Fotos'] });

    // A página mescla as pastas retornadas pelo diálogo
    const merged = mergeDuplicateRoots([], okRes.paths);
    expect(merged.roots).toEqual(['D:\\Fotos', 'E:\\Backup\\Fotos']);
    expect(merged.warnings).toEqual([]);

    const cancelRes = await pickDuplicatesFolderDialog(fakeDeps, async () => ({
      canceled: true,
      filePaths: []
    }));
    expect(cancelRes).toEqual({ selected: false, paths: [] });
  });

  it('ignora pastas repetidas (case-insensitive e sem barra final) e avisa sobre pastas aninhadas', () => {
    expect(normalizeFolderKey('D:\\Fotos\\')).toBe('d:\\fotos');
    expect(normalizeFolderKey('d:/fotos/')).toBe('d:\\fotos');
    expect(normalizeFolderKey('C:\\')).toBe('c:\\');

    // Repetidas
    const r1 = mergeDuplicateRoots(['D:\\Fotos'], ['d:\\fotos\\', 'D:/Fotos/']);
    expect(r1.roots).toEqual(['D:\\Fotos']);
    expect(r1.added).toEqual([]);
    expect(r1.warnings).toHaveLength(2);

    // Subpasta dentro de uma origem existente
    const r2 = mergeDuplicateRoots(['D:\\Fotos'], ['D:\\Fotos\\Viagem\\2025']);
    expect(r2.roots).toEqual(['D:\\Fotos']);
    expect(r2.added).toEqual([]);
    expect(r2.warnings[0]).toMatch(/já está incluída dentro/i);

    // Pasta pai contendo uma origem já adicionada
    const r3 = mergeDuplicateRoots(['D:\\Fotos\\Viagem'], ['D:\\Fotos']);
    expect(r3.roots).toEqual(['D:\\Fotos\\Viagem']);
    expect(r3.added).toEqual([]);
    expect(r3.warnings[0]).toMatch(/já contém a pasta de origem/i);

    // Exclusões repetidas
    const ex = mergeDuplicateExcluded(['D:\\Fotos\\Temp'], ['d:\\fotos\\temp\\', 'D:\\Fotos\\Cache']);
    expect(ex.excluded).toEqual(['D:\\Fotos\\Temp', 'D:\\Fotos\\Cache']);
    expect(ex.warnings).toHaveLength(1);
  });

  it('convivência entre configuração salva e pasta recebida da Análise de armazenamento', () => {
    const savedRoots = ['D:\\Documentos', 'E:\\Arquivos'];
    const fromStorageAnalyzer = 'F:\\Fotos\\';
    const combined = mergeDuplicateRoots(savedRoots, [fromStorageAnalyzer]);

    expect(combined.roots).toEqual(['D:\\Documentos', 'E:\\Arquivos', 'F:\\Fotos']);
    expect(combined.added).toEqual(['F:\\Fotos']);

    // Se a pasta da Análise de armazenamento já existir na config salva (mesmo com barra/caso diferente), não duplica
    const sameAgain = mergeDuplicateRoots(combined.roots, ['f:\\fotos']);
    expect(sameAgain.roots).toEqual(['D:\\Documentos', 'E:\\Arquivos', 'F:\\Fotos']);
  });
});
