import { BrowserWindow, app } from 'electron';
import { join } from 'node:path';
import { APP_HOST, APP_NAME, APP_PROTOCOL } from '@shared/constants/app';
import { isTrustedOrigin } from '@main/security/policy';

export interface CreateMainWindowOptions {
  preloadPath: string;
  devRendererUrl?: string;
  iconPath?: string;
  startMinimized: boolean;
  shouldCloseToTray: () => boolean;
  isQuitting: () => boolean;
}

export function createMainWindow(opts: CreateMainWindowOptions): BrowserWindow {
  const win = new BrowserWindow({
    title: APP_NAME,
    width: 1280,
    height: 820,
    minWidth: 1000,
    minHeight: 680,
    show: false,
    backgroundColor: '#0b0e14',
    autoHideMenuBar: true,
    icon: opts.iconPath,
    webPreferences: {
      preload: opts.preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      devTools: !app.isPackaged
    }
  });

  // Bloqueia pop-ups / window.open
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Bloqueia navegação para origens não confiáveis
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isTrustedOrigin(targetUrl, opts.devRendererUrl)) {
      event.preventDefault();
    }
  });

  win.once('ready-to-show', () => {
    if (!opts.startMinimized) {
      win.show();
    }
  });

  win.on('close', (event) => {
    if (!opts.isQuitting() && opts.shouldCloseToTray()) {
      event.preventDefault();
      win.hide();
    }
  });

  if (opts.devRendererUrl) {
    void win.loadURL(opts.devRendererUrl);
  } else {
    void win.loadURL(`${APP_PROTOCOL}://${APP_HOST}/index.html`);
  }

  return win;
}

export function resolvePreloadPath(): string {
  return join(__dirname, '../preload/index.js');
}

export function resolveRendererRoot(): string {
  return join(__dirname, '../renderer');
}
