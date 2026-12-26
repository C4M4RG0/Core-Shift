import { app, nativeImage, Notification, protocol, screen, session, shell, type BrowserWindow } from 'electron';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { APP_ID, APP_NAME, APP_PROTOCOL } from '@shared/constants/app';
import { IPC_EVENTS } from '@shared/constants/ipc-channels';
import type { DisplayInfo, MonitorSample } from '@shared/types/system';
import { CoreDatabase } from '@core/storage/database';
import { SettingsStore } from '@core/storage/settings';
import { AppLogger } from '@core/storage/logger';
import { HardwareCollector } from '@core/hardware/collector';
import { SystemMonitor } from '@core/system-monitor/monitor';
import { WindowsRegistryReader } from '@core/optimization-engine/registry-reader';
import { WindowsRegistryWriter } from '@core/optimization-engine/registry-writer';
import { OptimizationEngine } from '@core/optimization-engine/engine';
import { BackupService } from '@core/backup/backup-service';
import { ReliabilityService } from '@core/diagnostics/reliability';
import { InventoryService } from '@core/diagnostics/inventory';
import { UpdatesDriversService } from '@core/diagnostics/updates-drivers';
import { BatterySleepService } from '@core/diagnostics/battery-sleep';
import { AlertsService } from '@core/diagnostics/alerts-engine';
import { ProtectionsService } from '@core/diagnostics/protections';
import { SupportBundleService } from '@core/diagnostics/support-bundle';
import { SelfProfiler } from '@core/diagnostics/self-profiler';
import { ProcessManager } from '@core/processes/process-manager';
import { ServiceManager } from '@core/services/service-manager';
import { StartupManager } from '@core/windows-mgmt/startup-manager';
import { AppsManager } from '@core/windows-mgmt/apps-manager';
import { DebloatSnapshotService } from '@core/windows-mgmt/debloat-snapshot-service';
import {
  createInventoryPresenceChecker,
  DebloatRestoreService
} from '@core/windows-mgmt/debloat-restore-service';
import { createAppCleanupManager } from '@core/windows-mgmt/cleanup-manager';
import { DeepCleanSessionController } from '@core/deep-clean/session-controller';
import { QuarantineManager } from '@core/deep-clean/quarantine-manager';
import { WindowsOfficialCleanupService } from '@core/deep-clean/windows-official-actions';
import { StorageAnalyzerService } from '@core/deep-clean/storage-analyzer';
import { DuplicatesService } from '@core/duplicates/duplicates-service';
import { DuplicateThumbnailService } from '@core/duplicates/thumbnail-service';
import { DuplicatesRemovalService } from '@core/duplicates/duplicates-removal-service';
import { GamingService } from '@core/gaming/gaming-service';
import { NetworkService } from '@core/network/network-service';
import { ToolsService } from '@core/tools/tools-service';
import { BenchmarkService } from '@core/benchmarks/benchmark-service';
import { EssentialsInstallerService } from '@core/windows-mgmt/essentials-installer';
import { AppsUpdaterService } from '@core/windows-mgmt/apps-updater';
import { WinGetQueueLock } from '@core/windows-mgmt/winget-lock';
import { SystemMaintenanceService } from '@core/tools/maintenance-service';
import { createDefaultGpuAdapters, GpuDriversService } from '@core/gpu-drivers/gpu-drivers-service';
import {
  createDefaultDriversCenterAdapters,
  DriversCenterService
} from '@core/drivers-center/drivers-center-service';
import { isAllowedExternalUrl } from '@main/security/policy';
import { OPTIMIZATION_CATALOG } from '@optimizations/catalog';
import { hardenSession, serveRendererAsset } from '@main/security/policy';
import { registerIpcHandlers } from '@main/ipc/register';
import {
  createMainWindow,
  resolvePreloadPath,
  resolveRendererRoot,
  resolveWindowBackgroundColor,
  syncNativeThemeSource
} from '@main/windows/main-window';
import { ActiveOperationsRegistry } from '@main/windows/active-operations';
import { CloseConfirmationCoordinator } from '@main/windows/close-guard';
import { ensureMainWindowVisible, shouldQuitOnAllWindowsClosed } from '@main/windows/window-lifecycle';
import { AppTray } from '@main/tray';

const STARTUP_FLAG = '--startup';

app.setName(APP_NAME);

// Registra o protocolo privilegiado antes de `app.whenReady()`
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_PROTOCOL,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: false,
      stream: false
    }
  }
]);

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
  process.exit(0);
}

let mainWindow: BrowserWindow | null = null;
let recreateMainWindowFn: (() => BrowserWindow) | null = null;
let closeToTrayGetter: () => boolean = () => false;
let appTray: AppTray | null = null;
let isQuitting = false;
const closeCoordinator = new CloseConfirmationCoordinator();
let db: CoreDatabase | null = null;
let monitor: SystemMonitor | null = null;
let alertsService: AlertsService | null = null;
let selfProfiler: SelfProfiler | null = null;

function getDisplays(): DisplayInfo[] {
  const primaryId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, idx) => ({
    id: d.id,
    label: d.label || `Monitor ${idx + 1}`,
    widthPx: Math.round(d.size.width * d.scaleFactor),
    heightPx: Math.round(d.size.height * d.scaleFactor),
    scaleFactor: d.scaleFactor,
    refreshHz: d.displayFrequency > 0 ? Math.round(d.displayFrequency) : null,
    primary: d.id === primaryId,
    internal: d.internal
  }));
}

function getLoginArgs(): string[] {
  return (process.defaultApp && process.argv[1] ? [resolve(process.argv[1])] : []).concat(STARTUP_FLAG);
}

function getAutostart(): boolean {
  try {
    return app.getLoginItemSettings({ args: getLoginArgs() }).openAtLogin;
  } catch {
    return false;
  }
}

function setAutostart(enabled: boolean): boolean {
  try {
    app.setLoginItemSettings({ openAtLogin: enabled, args: getLoginArgs() });
    return getAutostart();
  } catch {
    return false;
  }
}

function resolveIconPath(kind: 'window' | 'tray'): string {
  if (app.isPackaged) {
    const trayPng = join(process.resourcesPath, 'tray', 'icon.png');
    if (existsSync(trayPng)) return trayPng;
  }
  const devIcon =
    kind === 'tray'
      ? join(process.cwd(), 'assets', 'tray', 'icon.png')
      : join(process.cwd(), 'build', 'icon.ico');
  return devIcon;
}

function showMainWindow(): void {
  if (!recreateMainWindowFn) return;
  mainWindow = ensureMainWindowVisible({
    getWindow: () => mainWindow,
    createWindow: recreateMainWindowFn
  });
}

app.on('second-instance', () => {
  showMainWindow();
});

app.whenReady().then(() => {
  app.setAppUserModelId(APP_ID);

  const userData = app.getPath('userData');
  const dbPath = join(userData, 'coreshift.sqlite');
  const settingsPath = join(userData, 'settings.json');
  const logFilePath = join(userData, 'logs', 'coreshift.log');

  db = new CoreDatabase(dbPath);
  const settings = new SettingsStore(settingsPath);
  const logger = new AppLogger(db, logFilePath);

  logger.info('app', `${APP_NAME} v${app.getVersion()} iniciado`, {
    electron: process.versions.electron,
    node: process.versions.node,
    packaged: app.isPackaged,
    dbAvailable: db.isAvailable
  });

  const devRendererUrl = !app.isPackaged ? process.env['ELECTRON_RENDERER_URL'] : undefined;
  const isDev = Boolean(devRendererUrl);

  hardenSession(session.defaultSession, isDev);

  if (!isDev) {
    const rendererRoot = resolveRendererRoot();
    protocol.handle(APP_PROTOCOL, (request) => serveRendererAsset(request.url, rendererRoot));
  }

  const hardware = new HardwareCollector(getDisplays, logger);
  const initialSettings = settings.get();
  monitor = new SystemMonitor(
    {
      intervalMs: initialSettings.monitorIntervalMs,
      maxHistory: initialSettings.historyPoints,
      enablePerfSampler: true,
      onTiming: (collector, durationMs, configuredIntervalMs) => {
        selfProfiler?.recordTiming(collector, durationMs, configuredIntervalMs);
      }
    },
    logger
  );

  selfProfiler = new SelfProfiler({
    getConfig: () => {
      const s = settings.get();
      return {
        monitorIntervalMs: s.monitorIntervalMs,
        effectiveIntervalMs: monitor?.getEffectiveIntervalMs() ?? s.monitorIntervalMs,
        historyPoints: s.historyPoints,
        backgroundAlertsEnabled: s.backgroundAlertsEnabled,
        visualCollectionSuspended: monitor?.isVisualSuspended() ?? false
      };
    },
    getProcessMetrics: () =>
      app.getAppMetrics().map((m) => ({
        pid: m.pid,
        type: m.type,
        cpuPct: Math.round(m.cpu.percentCPUUsage * 10) / 10,
        workingSetKB: Math.round(m.memory.workingSetSize)
      }))
  });

  const registryReader = new WindowsRegistryReader();
  const registryWriter = new WindowsRegistryWriter();
  const backup = new BackupService(db, logger);
  const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, registryReader, {
    allowApply: true,
    writer: registryWriter
  });
  const reliability = new ReliabilityService(undefined, logger);
  const updatesDrivers = new UpdatesDriversService(undefined, reliability, db, logger);
  const inventory = new InventoryService(db, hardware, logger, () => updatesDrivers.fetchDriversOnly(250));
  const batterySleep = new BatterySleepService(undefined, hardware, db, logger);
  const protections = new ProtectionsService(undefined, logger);
  const processes = new ProcessManager(logger);
  const services = new ServiceManager(logger, undefined, undefined, db);
  const startup = new StartupManager(logger);
  const debloatSnapshots = new DebloatSnapshotService(db, logger);
  const apps = new AppsManager(
    logger,
    undefined,
    async (filePath) => {
      try {
        const img = await app.getFileIcon(filePath, { size: 'normal' });
        const png = img.toPNG();
        return png.length > 0 ? png : null;
      } catch {
        return null;
      }
    },
    undefined,
    undefined,
    undefined,
    debloatSnapshots
  );
  const cleanup = createAppCleanupManager(logger);
  const quarantineManager = new QuarantineManager(db, join(userData, 'quarantine'), logger);
  const deepClean = new DeepCleanSessionController(logger, undefined, undefined, undefined, quarantineManager);
  const windowsOfficialClean = new WindowsOfficialCleanupService(logger);
  const storageAnalyzer = new StorageAnalyzerService(logger);
  const duplicates = new DuplicatesService(logger, join(userData, 'quarantine'));
  const duplicateThumbnails = new DuplicateThumbnailService(
    (sessionId, filePath) => duplicates.isPathInSession(sessionId, filePath),
    async (filePath, size) => {
      try {
        const thumb = await nativeImage.createThumbnailFromPath(filePath, { width: size, height: size });
        const png = thumb.toPNG();
        if (png.length > 0) return { png, kind: 'image' };
      } catch {
        // fallback para ícone do sistema
      }
      try {
        const icon = await app.getFileIcon(filePath, { size: 'normal' });
        const png = icon.toPNG();
        return { png: png.length > 0 ? png : null, kind: 'icon' };
      } catch {
        return { png: null, kind: 'icon' };
      }
    }
  );
  const duplicatesRemoval = new DuplicatesRemovalService(
    db,
    duplicates,
    quarantineManager,
    (filePath) => shell.trashItem(filePath),
    logger
  );
  const gaming = new GamingService(db, registryReader, registryWriter, logger);
  const network = new NetworkService(logger);
  const tools = new ToolsService(logger);
  const benchmarks = new BenchmarkService(db, logger);
  const wingetLock = new WinGetQueueLock();
  const debloatRestore = new DebloatRestoreService(
    debloatSnapshots,
    createInventoryPresenceChecker(apps),
    logger,
    undefined,
    undefined,
    undefined,
    wingetLock
  );
  const essentials = new EssentialsInstallerService(
    db,
    logger,
    undefined,
    (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_EVENTS.essentialsQueueChanged, state);
      }
    },
    1,
    wingetLock
  );
  const appUpdates = new AppsUpdaterService(db, logger, undefined, wingetLock, (state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_EVENTS.appUpdatesQueueChanged, state);
    }
  });
  const maintenance = new SystemMaintenanceService(
    hardware,
    network,
    cleanup,
    db,
    undefined,
    logger,
    (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_EVENTS.maintenanceQueueChanged, state);
      }
    }
  );
  const gpuDrivers = new GpuDriversService(
    hardware,
    db,
    createDefaultGpuAdapters(async (url) => {
      if (!isAllowedExternalUrl(url)) {
        throw new Error(`URL externa não permitida: ${url}`);
      }
      await shell.openExternal(url);
    }),
    undefined,
    logger,
    (jobState) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_EVENTS.gpuDriversJobChanged, jobState);
      }
    }
  );
  const driversCenter = new DriversCenterService(
    db,
    createDefaultDriversCenterAdapters(async (url) => {
      if (!isAllowedExternalUrl(url)) {
        throw new Error(`URL externa não permitida: ${url}`);
      }
      await shell.openExternal(url);
    }),
    logger,
    (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_EVENTS.driversCenterQueueChanged, state);
      }
    },
    undefined,
    undefined,
    join(userData, 'drivers-backup')
  );
  const supportBundle = new SupportBundleService(
    () => ({
      name: app.getName(),
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      isPackaged: app.isPackaged,
      databaseAvailable: db?.isAvailable ?? false,
      databaseError: db?.error ?? null,
      userDataPath: userData,
      autostart: getAutostart(),
      applyEnabled: true
    }),
    db,
    hardware,
    reliability,
    inventory
  );
  alertsService = new AlertsService(
    db,
    settings,
    monitor,
    hardware,
    reliability,
    (ev, backgroundAllowed) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_EVENTS.alertEvent, ev);
      }
      if (backgroundAllowed && Notification.isSupported()) {
        try {
          new Notification({
            title:
              ev.kind === 'triggered'
                ? `${APP_NAME} — Alerta: ${ev.ruleName}`
                : `${APP_NAME} — Recuperado: ${ev.ruleName}`,
            body: ev.evidenceSummary
          }).show();
        } catch {
          // ignore
        }
      }
    },
    logger
  );

  registerIpcHandlers({
    getMainWindow: () => mainWindow,
    devRendererUrl,
    db,
    settings,
    logger,
    hardware,
    monitor,
    engine,
    registryReader,
    backup,
    reliability,
    inventory,
    updatesDrivers,
    batterySleep,
    alerts: alertsService,
    protections,
    supportBundle,
    selfProfiler,
    processes,
    services,
    startup,
    apps,
    debloatSnapshots,
    debloatRestore,
    cleanup,
    deepClean,
    windowsOfficialClean,
    storageAnalyzer,
    duplicates,
    duplicateThumbnails,
    duplicatesRemoval,
    gaming,
    network,
    tools,
    benchmarks,
    essentials,
    appUpdates,
    gpuDrivers,
    driversCenter,
    maintenance,
    getAutostart,
    setAutostart,
    onSettingsChanged: () => {
      appTray?.refreshMenu();
      const currentTheme = settings.get().theme;
      syncNativeThemeSource(currentTheme);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setBackgroundColor(resolveWindowBackgroundColor(currentTheme));
      }
      const visible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized());
      monitor?.setVisibilityMode(visible, settings.get().backgroundAlertsEnabled);
    },
    logFilePath
  });

  const launchedAtStartup = process.argv.includes(STARTUP_FLAG);
  const startMinimized = launchedAtStartup && initialSettings.startMinimized;

  const activeOps = new ActiveOperationsRegistry();
  activeOps.registerProvider('maintenance', () =>
    maintenance.getQueueState().running ? 'Manutenção do sistema' : null
  );
  activeOps.registerProvider('drivers', () =>
    driversCenter.getQueueState().running ? 'Instalação de drivers' : null
  );
  activeOps.registerProvider('gpu-drivers', () => {
    const st = gpuDrivers.getJobState().status;
    return st === 'downloading' || st === 'verifying' || st === 'installer-opened'
      ? 'Instalação de driver de vídeo'
      : null;
  });
  activeOps.registerProvider('essentials', () =>
    essentials.getQueueState().running ? 'Instalação de programas essenciais' : null
  );
  activeOps.registerProvider('app-updates', () =>
    appUpdates.getQueueState().running ? 'Atualização de aplicativos' : null
  );
  activeOps.registerProvider('debloat', () =>
    apps.getDebloatQueueState().running ? 'Remoção de aplicativos (Debloat)' : null
  );
  activeOps.registerProvider('debloat-restore', () =>
    debloatRestore.getQueueState().running ? 'Restauração do Debloat' : null
  );
  activeOps.registerProvider('deep-clean', () =>
    deepClean.hasRunningExecution() ? 'Limpeza profunda / Quarentena' : null
  );
  activeOps.registerProvider('duplicates', () =>
    duplicatesRemoval.isRunning() ? 'Remoção de arquivos duplicados' : null
  );

  closeToTrayGetter = () => settings.get().closeToTray;

  const syncWindowVisibility = (visible: boolean) => {
    selfProfiler?.setWindowState(visible ? 'visible' : 'hidden');
    monitor?.setVisibilityMode(visible, settings.get().backgroundAlertsEnabled);
    selfProfiler?.captureNow();
  };

  const attachWindowListeners = (win: BrowserWindow) => {
    win.on('show', () => syncWindowVisibility(true));
    win.on('restore', () => syncWindowVisibility(true));
    win.on('hide', () => syncWindowVisibility(false));
    win.on('minimize', () => syncWindowVisibility(false));
    win.on('session-end', () => {
      if (activeOps.hasActiveOperations()) {
        logger.warn('app', `Encerramento de sessão do Windows com operações ativas: ${activeOps.getActiveOperations().join(', ')}`);
      }
    });
    win.on('closed', () => {
      if (mainWindow === win) mainWindow = null;
    });
  };

  recreateMainWindowFn = () => {
    const currentSettings = settings.get();
    const created = createMainWindow({
      preloadPath: resolvePreloadPath(),
      devRendererUrl,
      iconPath: resolveIconPath('window'),
      theme: currentSettings.theme,
      startMinimized: false,
      shouldCloseToTray: () => settings.get().closeToTray,
      isQuitting: () => isQuitting,
      confirmClose: (win) => closeCoordinator.confirmExitAttempt(win, () => activeOps.getActiveOperations()),
      getActiveOperations: () => activeOps.getActiveOperations(),
      onCloseCancelled: () => {
        isQuitting = false;
        closeCoordinator.reset();
      }
    });
    attachWindowListeners(created);
    return created;
  };

  mainWindow = createMainWindow({
    preloadPath: resolvePreloadPath(),
    devRendererUrl,
    iconPath: resolveIconPath('window'),
    theme: initialSettings.theme,
    startMinimized,
    shouldCloseToTray: () => settings.get().closeToTray,
    isQuitting: () => isQuitting,
    getActiveOperations: () => activeOps.getActiveOperations(),
    onCloseCancelled: () => {
      isQuitting = false;
    }
  });
  attachWindowListeners(mainWindow);
  if (startMinimized) {
    syncWindowVisibility(false);
  }

  // Emite amostras em tempo real para o renderer quando a janela existe
  monitor.on('sample', (sample: MonitorSample) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_EVENTS.monitorSample, sample);
    }
  });
  monitor.start();
  alertsService.start();
  selfProfiler.start(5000);

  // Pré-aquece o inventário de hardware sem bloquear a abertura da janela
  void hardware.getSystemInfo(false);

  appTray = new AppTray({
    iconPath: resolveIconPath('tray'),
    onShow: showMainWindow,
    onNavigate: (route) => {
      showMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_EVENTS.navigate, route);
      }
    },
    getAutostart,
    onToggleAutostart: (enabled) => setAutostart(enabled),
    getBackgroundAlerts: () => settings.get().backgroundAlertsEnabled,
    onToggleBackgroundAlerts: (enabled) => {
      const updated = settings.update({ backgroundAlertsEnabled: enabled });
      const visible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized());
      monitor?.setVisibilityMode(visible, updated.backgroundAlertsEnabled);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_EVENTS.settingsChanged, updated);
      }
    },
    onQuit: () => {
      if (!closeCoordinator.confirmExitAttempt(mainWindow, () => activeOps.getActiveOperations())) {
        return;
      }
      isQuitting = true;
      app.quit();
    }
  });
  appTray.init();

  // No desligamento/encerramento externo (before-quit sem confirmação prévia), protege operações ativas sem perguntar duas vezes
  app.on('before-quit', (event) => {
    if (!closeCoordinator.confirmExitAttempt(mainWindow, () => activeOps.getActiveOperations())) {
      event.preventDefault();
      isQuitting = false;
      return;
    }
    isQuitting = true;
  });
});

app.on('window-all-closed', () => {
  if (shouldQuitOnAllWindowsClosed(isQuitting, closeToTrayGetter())) {
    app.quit();
  }
});

app.on('will-quit', () => {
  selfProfiler?.stop();
  alertsService?.stop();
  monitor?.stop();
  appTray?.destroy();
  db?.close();
});
