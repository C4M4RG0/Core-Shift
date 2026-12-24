import type { BrowserWindow } from 'electron';

/**
 * Decide se o processo principal deve ser encerrado quando todas as janelas forem fechadas.
 * - Com "Minimizar para a bandeja ao fechar" desligado (`closeToTray === false`),
 *   fechar a janela pelo X encerra o aplicativo (nunca deixa processo fantasma inacessível).
 * - Com `closeToTray === true`, só encerra quando houver saída explícita (`isQuitting === true`).
 */
export function shouldQuitOnAllWindowsClosed(isQuitting: boolean, closeToTray: boolean): boolean {
  return isQuitting || !closeToTray;
}

/**
 * Garante que a janela principal esteja visível e em foco.
 * Se a janela ainda não existir ou tiver sido destruída, recria-a antes de exibir.
 */
export function ensureMainWindowVisible(opts: {
  getWindow: () => BrowserWindow | null;
  createWindow: () => BrowserWindow;
}): BrowserWindow {
  let win = opts.getWindow();
  if (!win || win.isDestroyed()) {
    win = opts.createWindow();
  }
  if (win.isMinimized()) {
    win.restore();
  }
  win.show();
  win.focus();
  return win;
}
