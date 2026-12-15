import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockOpenPath = vi.fn();
vi.mock('electron', () => ({
  app: { getPath: () => 'C:\\Temp', getVersion: () => '2.1.1' },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  ipcMain: { handle: vi.fn() },
  shell: {
    openPath: (...args: unknown[]) => mockOpenPath(...args),
    openExternal: vi.fn(),
    showItemInFolder: vi.fn()
  }
}));

import { handleDuplicatesOpenFile } from '@main/ipc/register';
import type { IpcDeps } from '@main/ipc/handlers/types';
import {
  assertSafeToOpenInDefaultApp,
  DANGEROUS_EXECUTABLE_EXTENSIONS,
  EXECUTABLE_OPEN_BLOCKED_NOTE,
  extractNormalizedExtension,
  isSafeToOpenInDefaultApp
} from '@shared/lib/safe-open-file';
import type { DuplicateFileEntry } from '@shared/types/duplicates';
import {
  DuplicateFilePreviewPanel,
  DuplicateSideBySideComparePanel
} from '../src/renderer/components/duplicates/DuplicatePreviewAndCompare';

function makeFileEntry(filePath: string, extension: string): DuplicateFileEntry {
  const parts = filePath.split('\\');
  const name = parts[parts.length - 1] ?? filePath;
  const dir = parts.slice(0, -1).join('\\');
  return {
    id: `id-${name}`,
    path: filePath,
    name,
    dir,
    extension,
    sizeBytes: 2048,
    mtimeMs: 1_700_000_000_000,
    ctimeMs: 1_700_000_000_000,
    capturedAtMs: null,
    captureDateUnavailable: true,
    comparedDateMs: 1_700_000_000_000,
    sha256: 'a'.repeat(64),
    imageWidth: null,
    imageHeight: null,
    cameraMake: null,
    cameraModel: null
  };
}

describe('v2.1.1 Etapa 3 — Bloqueio de executáveis ao "Abrir no aplicativo padrão"', () => {
  beforeEach(() => {
    mockOpenPath.mockReset();
    mockOpenPath.mockResolvedValue('');
  });

  const fakeDeps = {
    duplicates: {
      isPathInSession: vi.fn(() => true)
    }
  } as unknown as Pick<IpcDeps, 'duplicates'>;

  it('recusa todos os tipos executáveis/perigosos no IPC sem chamar shell.openPath (incluindo maiúsculas, extensão dupla, pontos finais e ADS)', async () => {
    const blockedCases = [
      ...DANGEROUS_EXECUTABLE_EXTENSIONS.map((ext) => `C:\\Users\\Demo\\Downloads\\arquivo${ext}`),
      'C:\\Users\\Demo\\Downloads\\INSTALADOR.EXE',
      'C:\\Users\\Demo\\Downloads\\SCRIPT.PS1',
      'C:\\Users\\Demo\\Downloads\\ATALHO.LNK',
      'C:\\Users\\Demo\\Downloads\\foto.jpg.exe',
      'C:\\Users\\Demo\\Downloads\\relatorio.pdf.bat',
      'C:\\Users\\Demo\\Downloads\\video.mp4.lnk',
      'C:\\Users\\Demo\\Downloads\\nota.txt.vbs',
      'C:\\Users\\Demo\\Downloads\\setup.exe.',
      'C:\\Users\\Demo\\Downloads\\setup.exe   ',
      'C:\\Users\\Demo\\Downloads\\foto.jpg:evil.exe',
      'C:\\Users\\Demo\\Downloads\\arquivo_sem_extensao'
    ];

    for (const filePath of blockedCases) {
      expect(isSafeToOpenInDefaultApp(filePath), `esperava bloquear ${filePath}`).toBe(false);
      expect(() => assertSafeToOpenInDefaultApp(filePath)).toThrow(EXECUTABLE_OPEN_BLOCKED_NOTE);
      await expect(
        handleDuplicatesOpenFile(fakeDeps, { sessionId: 'sess-1', filePath })
      ).rejects.toThrow(EXECUTABLE_OPEN_BLOCKED_NOTE);
    }

    expect(mockOpenPath).not.toHaveBeenCalled();
  });

  it('permite abrir imagens, vídeos, áudio, documentos, textos e compactados no IPC', async () => {
    const allowedCases = [
      'C:\\Users\\Demo\\Fotos\\ferias.jpg',
      'C:\\Users\\Demo\\Fotos\\CAPTURA.PNG',
      'C:\\Users\\Demo\\Fotos\\banner.webp',
      'C:\\Users\\Demo\\Videos\\clipe.mp4',
      'C:\\Users\\Demo\\Musicas\\faixa.mp3',
      'C:\\Users\\Demo\\Docs\\manual.pdf',
      'C:\\Users\\Demo\\Docs\\notas.txt',
      'C:\\Users\\Demo\\Backups\\pacote.zip'
    ];

    for (const filePath of allowedCases) {
      expect(isSafeToOpenInDefaultApp(filePath), `esperava permitir ${filePath}`).toBe(true);
      const res = await handleDuplicatesOpenFile(fakeDeps, { sessionId: 'sess-1', filePath });
      expect(res).toEqual({ opened: true });
    }

    expect(mockOpenPath).toHaveBeenCalledTimes(allowedCases.length);
    expect(mockOpenPath).toHaveBeenCalledWith('C:\\Users\\Demo\\Fotos\\ferias.jpg');
  });

  it('recusa arquivo fora da sessão atual antes de abrir', async () => {
    const outOfSessionDeps = {
      duplicates: {
        isPathInSession: vi.fn(() => false)
      }
    } as unknown as Pick<IpcDeps, 'duplicates'>;

    await expect(
      handleDuplicatesOpenFile(outOfSessionDeps, {
        sessionId: 'sess-1',
        filePath: 'C:\\Users\\Demo\\Fotos\\ferias.jpg'
      })
    ).rejects.toThrow(/fora do resultado/i);
    expect(mockOpenPath).not.toHaveBeenCalled();
  });

  it('esconde o botão "Abrir" na pré-visualização e na comparação para executáveis e mantém para imagens', () => {
    const exeFile = makeFileEntry('C:\\Users\\Demo\\Downloads\\foto.jpg.exe', '.exe');
    const imgFile = makeFileEntry('C:\\Users\\Demo\\Fotos\\viagem.jpg', '.jpg');

    const exePreviewHtml = renderToStaticMarkup(
      React.createElement(DuplicateFilePreviewPanel, {
        sessionId: 'sess-1',
        file: exeFile,
        onClose: () => {},
        onOpenFile: () => {},
        onShowInFolder: () => {}
      })
    );
    expect(exePreviewHtml).not.toContain('Abrir no aplicativo padrão');
    expect(exePreviewHtml).toContain('Mostrar na pasta');
    expect(exePreviewHtml).toContain(EXECUTABLE_OPEN_BLOCKED_NOTE);

    const imgPreviewHtml = renderToStaticMarkup(
      React.createElement(DuplicateFilePreviewPanel, {
        sessionId: 'sess-1',
        file: imgFile,
        onClose: () => {},
        onOpenFile: () => {},
        onShowInFolder: () => {}
      })
    );
    expect(imgPreviewHtml).toContain('Abrir no aplicativo padrão');
    expect(imgPreviewHtml).toContain('Mostrar na pasta');
    expect(imgPreviewHtml).not.toContain(EXECUTABLE_OPEN_BLOCKED_NOTE);

    const compareHtml = renderToStaticMarkup(
      React.createElement(DuplicateSideBySideComparePanel, {
        sessionId: 'sess-1',
        files: [exeFile, imgFile],
        onClose: () => {},
        onOpenFile: () => {},
        onShowInFolder: () => {}
      })
    );
    // Só o arquivo de imagem renderiza o botão "Abrir", e o executável exibe a nota de bloqueio
    const openButtons = compareHtml.match(/>Abrir</g) ?? [];
    expect(openButtons).toHaveLength(1);
    expect(compareHtml).toContain('Mostrar na pasta');
    expect(compareHtml).toContain(EXECUTABLE_OPEN_BLOCKED_NOTE);
    expect(extractNormalizedExtension('C:\\foto.JPG')).toBe('.jpg');
  });
});
