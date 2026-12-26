import { BrowserWindow, app, nativeTheme } from 'electron';
import { join } from 'node:path';
import { APP_HOST, APP_NAME, APP_PROTOCOL } from '@shared/constants/app';
import type { ThemeMode } from '@shared/types/app';
import { isTrustedOrigin } from '@main/security/policy';
import { confirmCloseDuringActiveOperations, confirmCloseDuringMaintenance } from './close-guard';

export const WINDOW_BG_DARK = '#1E1F21';
export const WINDOW_BG_LIGHT = '#F3F3F2';

export function resolveWindowBackgroundColor(
  theme: ThemeMode,
  shouldUseDarkColors: boolean = nativeTheme.shouldUseDarkColors
): string {
  if (theme === 'light') return WINDOW_BG_LIGHT;
  if (theme === 'dark') return WINDOW_BG_DARK;
  return shouldUseDarkColors ? WINDOW_BG_DARK : WINDOW_BG_LIGHT;
}

export function syncNativeThemeSource(theme: ThemeMode): void {
  nativeTheme.themeSource = theme;
}

export interface CreateMainWindowOptions {
  preloadPath: string;
  devRendererUrl?: string;
  iconPath?: string;
  theme?: ThemeMode;
  startMinimized: boolean;
  shouldCloseToTray: () => boolean;
  isQuitting: () => boolean;
  confirmClose?: (win: BrowserWindow) => boolean;
  isMaintenanceRunning?: () => boolean;
  getActiveOperations?: () => readonly string[];
  onCloseCancelled?: () => void;
}

export function createMainWindow(opts: CreateMainWindowOptions): BrowserWindow {
  const initialTheme = opts.theme ?? 'dark';
  syncNativeThemeSource(initialTheme);

  const win = new BrowserWindow({
    title: APP_NAME,
    width: 1280,
    height: 820,
    minWidth: 1000,
    minHeight: 680,
    show: false,
    backgroundColor: resolveWindowBackgroundColor(initialTheme),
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
      return;
    }
    if (opts.confirmClose) {
      if (!opts.confirmClose(win)) {
        event.preventDefault();
        opts.onCloseCancelled?.();
      }
      return;
    }
    if (opts.getActiveOperations) {
      if (!confirmCloseDuringActiveOperations(win, opts.getActiveOperations)) {
        event.preventDefault();
        opts.onCloseCancelled?.();
      }
      return;
    }
    if (opts.isMaintenanceRunning && !confirmCloseDuringMaintenance(win, opts.isMaintenanceRunning)) {
      event.preventDefault();
      opts.onCloseCancelled?.();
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
