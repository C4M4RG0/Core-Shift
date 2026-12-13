import { app, dialog, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { z } from 'zod';
import { IPC_EVENTS, IPC_INVOKE } from '@shared/constants/ipc-channels';
import {
  alertDeleteArgsSchema,
  alertRuleInputSchema,
  alertToggleArgsSchema,
  applyArgsSchema,
  appRemoveAppxArgsSchema,
  appResolveIconArgsSchema,
  appUpdatesStartArgsSchema,
  autostartArgsSchema,
  backupGetArgsSchema,
  backupRevertArgsSchema,
  batterySleepQueryArgsSchema,
  benchmarksDeleteArgsSchema,
  benchmarksRunArgsSchema,
  cleanupExecuteArgsSchema,
  cleanupPreparePlanArgsSchema,
  debloatBatchStartArgsSchema,
  debloatRemoveElevatedArgsSchema,
  deepCleanEligibleIdsArgsSchema,
  deepCleanExternalToggleArgsSchema,
  deepCleanPlanCreateArgsSchema,
  deepCleanPlanExecuteArgsSchema,
  deepCleanPlanIdArgsSchema,
  deepCleanQuarantinePurgeArgsSchema,
  deepCleanQuarantineRestoreArgsSchema,
  deepCleanScanPageArgsSchema,
  deepCleanScanStartArgsSchema,
  deepCleanSelectionSummaryArgsSchema,
  deepCleanSessionIdArgsSchema,
  deepCleanWindowsOfficialRunArgsSchema,
  detectArgsSchema,
  driversCenterBackupIdArgsSchema,
  driversCenterConfirmBoardRevisionArgsSchema,
  driversCenterConfirmModelArgsSchema,
  driversCenterDeviceOfferArgsSchema,
  driversCenterRemoveBackupArgsSchema,
  driversCenterScanArgsSchema,
  driversCenterStartArgsSchema,
  emptyArgsSchema,
  essentialsStartArgsSchema,
  gamingDeleteProfileArgsSchema,
  gamingSaveProfileArgsSchema,
  gamingSetPowerPlanArgsSchema,
  gpuDriversStartOfferArgsSchema,
  gpuDriversStatusArgsSchema,
  inventoryCaptureArgsSchema,
  inventoryCompareArgsSchema,
  inventoryDeleteArgsSchema,
  inventoryListArgsSchema,
  logsListArgsSchema,
  maintenancePrepareTempPlanArgsSchema,
  maintenanceStartArgsSchema,
  networkExportArgsSchema,
  networkPingArgsSchema,
  openExternalArgsSchema,
  openWindowsSettingsArgsSchema,
  operationsListArgsSchema,
  processTerminateArgsSchema,
  reliabilityExportArgsSchema,
  reliabilityQuerySchema,
  serviceControlArgsSchema,
  settingsPatchSchema,
  simulateArgsSchema,
  startupToggleArgsSchema,
  storageAnalysisIdArgsSchema,
  storageAnalysisStartArgsSchema,
  supportBundleOptionsSchema,
  toolsIntegrityCheckArgsSchema,
  toolsOpenUriArgsSchema,
  toolsRestartExplorerArgsSchema,
  updatesDriversQueryArgsSchema
} from '@shared/schemas/ipc';
import type { AppInfo, IpcResult, ProcessResourceUsage } from '@shared/types/app';
import type { SystemContext } from '@shared/types/optimization';
import type { HardwareCollector } from '@core/hardware/collector';
import type { SystemMonitor } from '@core/system-monitor/monitor';
import type { OptimizationEngine } from '@core/optimization-engine/engine';
import type { RegistryReader } from '@core/optimization-engine/registry-reader';
import type { BackupService } from '@core/backup/backup-service';
import { OPTIMIZATION_PROFILES } from '@optimizations/profiles';
import type { CoreDatabase } from '@core/storage/database';
import type { SettingsStore } from '@core/storage/settings';
import type { AppLogger } from '@core/storage/logger';
import { formatReliabilityExport, type ReliabilityService } from '@core/diagnostics/reliability';
import type { InventoryService } from '@core/diagnostics/inventory';
import type { UpdatesDriversService } from '@core/diagnostics/updates-drivers';
import type { BatterySleepService } from '@core/diagnostics/battery-sleep';
import type { AlertsService } from '@core/diagnostics/alerts-engine';
import type { ProtectionsService } from '@core/diagnostics/protections';
import type { SupportBundleService } from '@core/diagnostics/support-bundle';
import type { SelfProfiler } from '@core/diagnostics/self-profiler';
import type { ProcessManager } from '@core/processes/process-manager';
import type { ServiceManager } from '@core/services/service-manager';
import type { StartupManager } from '@core/windows-mgmt/startup-manager';
import type { AppsManager } from '@core/windows-mgmt/apps-manager';
import type { CleanupManager } from '@core/windows-mgmt/cleanup-manager';
import type { DeepCleanSessionController } from '@core/deep-clean/session-controller';
import type { WindowsOfficialCleanupService } from '@core/deep-clean/windows-official-actions';
import type { StorageAnalyzerService } from '@core/deep-clean/storage-analyzer';
import type { GamingService } from '@core/gaming/gaming-service';
import type { NetworkService } from '@core/network/network-service';
import type { ToolsService } from '@core/tools/tools-service';
import type { BenchmarkService } from '@core/benchmarks/benchmark-service';
import type { EssentialsInstallerService } from '@core/windows-mgmt/essentials-installer';
import type { AppsUpdaterService } from '@core/windows-mgmt/apps-updater';
import type { GpuDriversService } from '@core/gpu-drivers/gpu-drivers-service';
import type { DriversCenterService } from '@core/drivers-center/drivers-center-service';
import type { SystemMaintenanceService } from '@core/tools/maintenance-service';
import { isAllowedExternalUrl, validateIpcSender } from '@main/security/policy';

export interface IpcDeps {
  getMainWindow: () => BrowserWindow | null;
  devRendererUrl?: string;
  db: CoreDatabase;
  settings: SettingsStore;
  logger: AppLogger;
  hardware: HardwareCollector;
  monitor: SystemMonitor;
  engine: OptimizationEngine;
  registryReader: RegistryReader;
  backup: BackupService;
  reliability: ReliabilityService;
  inventory: InventoryService;
  updatesDrivers: UpdatesDriversService;
  batterySleep: BatterySleepService;
  alerts: AlertsService;
  protections: ProtectionsService;
  supportBundle: SupportBundleService;
  selfProfiler: SelfProfiler;
  processes: ProcessManager;
  services: ServiceManager;
  startup: StartupManager;
  apps: AppsManager;
  cleanup: CleanupManager;
  deepClean: DeepCleanSessionController;
  windowsOfficialClean: WindowsOfficialCleanupService;
  storageAnalyzer: StorageAnalyzerService;
  gaming: GamingService;
  network: NetworkService;
  tools: ToolsService;
  benchmarks: BenchmarkService;
  essentials: EssentialsInstallerService;
  appUpdates: AppsUpdaterService;
  gpuDrivers: GpuDriversService;
  driversCenter: DriversCenterService;
  maintenance: SystemMaintenanceService;
  getAutostart: () => boolean;
  setAutostart: (enabled: boolean) => boolean;
  onSettingsChanged: () => void;
  logFilePath: string;
}

function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

function fail(code: string, message: string): IpcResult<never> {
  return { ok: false, error: { code, message } };
}

export function registerIpcHandlers(deps: IpcDeps): void {
  function handle<TSchema extends z.ZodTypeAny, TRes>(
    channel: string,
    schema: TSchema,
    fn: (args: z.infer<TSchema>, event: IpcMainInvokeEvent) => Promise<TRes> | TRes
  ): void {
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, async (event, rawArgs): Promise<IpcResult<TRes>> => {
      if (!validateIpcSender(event, deps.getMainWindow, deps.devRendererUrl)) {
        deps.logger.warn('security', `IPC rejeitado por origem não confiável no canal ${channel}`);
        return fail('UNAUTHORIZED_SENDER', 'Origem IPC não autorizada.');
      }

      const parsed = schema.safeParse(rawArgs);
      if (!parsed.success) {
        deps.logger.warn('ipc', `Parâmetros inválidos em ${channel}`, {
          issues: parsed.error.issues.slice(0, 5)
        });
        return fail('INVALID_PARAMS', 'Parâmetros inválidos para a operação solicitada.');
      }

      try {
        const data = await fn(parsed.data, event);
        return ok(data);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        deps.logger.error('ipc', `Erro em ${channel}: ${message}`);
        return fail('INTERNAL_ERROR', message);
      }
    });
  }

  async function buildSystemContext(): Promise<SystemContext> {
    const sys = await deps.hardware.getSystemInfo(false);
    return {
      build: sys.os.build,
      isWindows11: sys.os.isWindows11,
      editionId: sys.os.editionId,
      chassis: sys.board.chassis,
      gpuVendors: sys.gpus.map((g) => g.vendor),
      userIsAdmin: sys.os.userIsAdmin
    };
  }

  handle(IPC_INVOKE.appInfo, emptyArgsSchema, (): AppInfo => ({
    name: app.getName(),
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    isPackaged: app.isPackaged,
    databaseAvailable: deps.db.isAvailable,
    databaseError: deps.db.error,
    userDataPath: app.getPath('userData'),
    autostart: deps.getAutostart(),
    applyEnabled: true
  }));

  handle(IPC_INVOKE.appResourceUsage, emptyArgsSchema, (): ProcessResourceUsage[] =>
    app.getAppMetrics().map((m) => ({
      pid: m.pid,
      type: m.type,
      cpuPct: Math.round(m.cpu.percentCPUUsage * 10) / 10,
      workingSetKB: Math.round(m.memory.workingSetSize)
    }))
  );

  handle(IPC_INVOKE.appSelfProfile, emptyArgsSchema, () => deps.selfProfiler.getReport());
  handle(IPC_INVOKE.appSelfProfileReset, emptyArgsSchema, () => {
    deps.selfProfiler.reset();
    return deps.selfProfiler.getReport();
  });

  handle(IPC_INVOKE.appSetAutostart, autostartArgsSchema, ({ enabled }) => {
    const applied = deps.setAutostart(enabled);
    deps.logger.info('app', `Inicialização com o Windows alterada para ${applied ? 'ativa' : 'inativa'}`);
    return { autostart: applied };
  });

  handle(IPC_INVOKE.appOpenExternal, openExternalArgsSchema, async ({ url }) => {
    if (!isAllowedExternalUrl(url)) {
      throw new Error('Domínio não permitido para abertura externa.');
    }
    await shell.openExternal(url);
    return { opened: true };
  });

  handle(IPC_INVOKE.appOpenLogsFolder, emptyArgsSchema, async () => {
    await shell.openPath(dirname(deps.logFilePath));
    return { opened: true };
  });

  handle(IPC_INVOKE.systemInfo, emptyArgsSchema, () => deps.hardware.getSystemInfo(false));
  handle(IPC_INVOKE.systemRefresh, emptyArgsSchema, () => deps.hardware.getSystemInfo(true));
  handle(IPC_INVOKE.monitorHistory, emptyArgsSchema, () => deps.monitor.getHistory());
  handle(IPC_INVOKE.memoryDetails, emptyArgsSchema, () => deps.hardware.getMemoryDetails());
  handle(IPC_INVOKE.cpuDetails, emptyArgsSchema, () => deps.hardware.getCpuDetails());

  handle(IPC_INVOKE.settingsGet, emptyArgsSchema, () => deps.settings.get());
  handle(IPC_INVOKE.settingsUpdate, settingsPatchSchema, (patch) => {
    const updated = deps.settings.update(patch);
    deps.monitor.configure({
      intervalMs: updated.monitorIntervalMs,
      maxHistory: updated.historyPoints
    });
    deps.onSettingsChanged();
    const win = deps.getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_EVENTS.settingsChanged, updated);
    }
    deps.logger.info('settings', 'Preferências atualizadas', patch);
    return updated;
  });

  handle(IPC_INVOKE.optimizationsList, emptyArgsSchema, () => deps.engine.list());
  handle(IPC_INVOKE.optimizationsProfiles, emptyArgsSchema, () => OPTIMIZATION_PROFILES);

  handle(IPC_INVOKE.optimizationsDetect, detectArgsSchema, async (args) => {
    const ctx = await buildSystemContext();
    const results = await deps.engine.detectMany(args?.ids, ctx);
    deps.db.recordOperation({
      id: `det-${Date.now()}`,
      ts: Date.now(),
      kind: 'detection',
      optimizationIds: results.map((r) => r.id),
      summary: `Detecção concluída (${results.length} itens avaliados)`
    });
    return results;
  });

  handle(IPC_INVOKE.optimizationsSimulate, simulateArgsSchema, async ({ ids }) => {
    const ctx = await buildSystemContext();
    const plan = await deps.engine.simulate(ids, ctx);
    deps.db.recordOperation({
      id: plan.id,
      ts: plan.createdAt,
      kind: 'simulation',
      optimizationIds: ids,
      summary: `Simulação: ${plan.summary.willApply} aplicáveis, ${plan.summary.skipped} ignoradas`
    });
    deps.logger.info('optimization', `Simulação gerada (${plan.id})`, plan.summary);
    return plan;
  });

  handle(IPC_INVOKE.optimizationsApply, applyArgsSchema, async ({ ids, label, sourceProfile }) => {
    const ctx = await buildSystemContext();
    const report = await deps.engine.apply(ids, ctx, deps.backup, { label, sourceProfile });
    deps.db.recordOperation({
      id: report.snapshotId ?? `app-${Date.now()}`,
      ts: report.executedAt,
      kind: 'apply',
      optimizationIds: ids,
      summary: `Aplicação: ${report.summary.applied} aplicada(s), ${report.summary.skipped} ignorada(s), ${report.summary.rolledBack} revertida(s) por falha, ${report.summary.failed} erro(s)`
    });
    deps.logger.info('optimization', 'Aplicação concluída', report.summary);
    return report;
  });

  handle(IPC_INVOKE.backupList, emptyArgsSchema, () => deps.backup.listSnapshots(100));
  handle(IPC_INVOKE.backupGet, backupGetArgsSchema, ({ id }) => deps.backup.getSnapshot(id));
  handle(IPC_INVOKE.backupCompare, backupGetArgsSchema, ({ id }) =>
    deps.backup.compareWithCurrent(id, deps.registryReader)
  );
  handle(IPC_INVOKE.backupRevert, backupRevertArgsSchema, async ({ snapshotId, optimizationId }) => {
    const report = await deps.engine.revertSnapshot(snapshotId, deps.backup, optimizationId);
    deps.db.recordOperation({
      id: `rev-${Date.now()}`,
      ts: report.executedAt,
      kind: 'revert',
      optimizationIds: report.items.map((i) => i.optimizationId),
      summary: `Reversão (${snapshotId.slice(0, 14)}): ${report.summary.reverted} revertida(s), ${report.summary.failed} falha(s)`
    });
    deps.logger.info('backup', `Reversão concluída para ${snapshotId}`, report.summary);
    return report;
  });

  handle(IPC_INVOKE.backupExport, backupGetArgsSchema, async ({ id }) => {
    const win = deps.getMainWindow();
    const json = deps.backup.exportSnapshotJson(id);
    const dialogOpts = {
      title: 'Exportar backup de snapshot do CoreShift',
      defaultPath: `coreshift-backup-${id.slice(0, 14)}.json`,
      filters: [{ name: 'Backup JSON CoreShift', extensions: ['json'] }]
    };
    const res = win ? await dialog.showSaveDialog(win, dialogOpts) : await dialog.showSaveDialog(dialogOpts);
    if (res.canceled || !res.filePath) return { saved: false, path: null };
    await writeFile(res.filePath, json, 'utf8');
    deps.logger.info('backup', `Backup exportado (${id})`);
    return { saved: true, path: res.filePath };
  });

  handle(IPC_INVOKE.backupImport, emptyArgsSchema, async () => {
    const win = deps.getMainWindow();
    const dialogOpts = {
      title: 'Importar backup validado do CoreShift',
      properties: ['openFile'] as Array<'openFile'>,
      filters: [{ name: 'Backup JSON CoreShift', extensions: ['json'] }]
    };
    const res = win ? await dialog.showOpenDialog(win, dialogOpts) : await dialog.showOpenDialog(dialogOpts);
    if (res.canceled || !res.filePaths[0]) return { imported: false, snapshot: null };
    const raw = await readFile(res.filePaths[0], 'utf8');
    const snapshot = deps.backup.importSnapshotJson(raw);
    return { imported: true, snapshot };
  });

  handle(IPC_INVOKE.logsList, logsListArgsSchema, (args) =>
    deps.db.listLogs(args?.limit ?? 200, args?.level)
  );

  handle(IPC_INVOKE.operationsList, operationsListArgsSchema, (args) =>
    deps.db.listOperations(args?.limit ?? 100)
  );

  handle(IPC_INVOKE.reliabilityQuery, reliabilityQuerySchema, (args) => deps.reliability.query(args));

  handle(IPC_INVOKE.reliabilityExportPreview, reliabilityExportArgsSchema, async ({ query, options }) => {
    const [report, sys] = await Promise.all([
      deps.reliability.query({ ...query, page: 1, pageSize: 100 }),
      deps.hardware.getSystemInfo(false).catch(() => null)
    ]);
    return {
      text: formatReliabilityExport(report, options, sys?.os.computerName ?? null),
      totalGroups: report.totalGroups,
      totalEvents: report.totalEvents
    };
  });

  handle(IPC_INVOKE.reliabilityExportSave, reliabilityExportArgsSchema, async ({ query, options }) => {
    const win = deps.getMainWindow();
    const [report, sys] = await Promise.all([
      deps.reliability.query({ ...query, page: 1, pageSize: 100 }),
      deps.hardware.getSystemInfo(false).catch(() => null)
    ]);
    const text = formatReliabilityExport(report, options, sys?.os.computerName ?? null);
    const defaultName = `coreshift-confiabilidade-${new Date().toISOString().slice(0, 10)}.md`;
    const dialogOpts = {
      title: 'Exportar resumo da Central de Confiabilidade',
      defaultPath: defaultName,
      filters: [
        { name: 'Markdown', extensions: ['md'] },
        { name: 'Texto', extensions: ['txt'] }
      ]
    };
    const res = win ? await dialog.showSaveDialog(win, dialogOpts) : await dialog.showSaveDialog(dialogOpts);
    if (res.canceled || !res.filePath) {
      return { saved: false, path: null };
    }
    await writeFile(res.filePath, text, 'utf8');
    deps.logger.info('reliability', 'Resumo de confiabilidade exportado pelo usuário');
    return { saved: true, path: res.filePath };
  });

  handle(IPC_INVOKE.inventoryCapture, inventoryCaptureArgsSchema, (args) =>
    deps.inventory.captureManual(args?.label)
  );

  handle(IPC_INVOKE.inventoryList, inventoryListArgsSchema, (args) =>
    deps.inventory.listCaptures(args?.limit ?? 50)
  );

  handle(IPC_INVOKE.inventoryCompare, inventoryCompareArgsSchema, ({ fromId, toId }) =>
    deps.inventory.compare(fromId, toId)
  );

  handle(IPC_INVOKE.inventoryDelete, inventoryDeleteArgsSchema, ({ id }) => ({
    deleted: deps.inventory.deleteCapture(id)
  }));

  handle(IPC_INVOKE.updatesDriversQuery, updatesDriversQueryArgsSchema, (args) =>
    deps.updatesDrivers.query(args)
  );

  handle(IPC_INVOKE.updatesDriversCompare, inventoryCompareArgsSchema, ({ fromId, toId }) =>
    deps.updatesDrivers.compareCaptureDrivers(fromId, toId)
  );

  handle(IPC_INVOKE.batterySleepQuery, batterySleepQueryArgsSchema, (args) =>
    deps.batterySleep.query(args?.days ?? 14)
  );

  handle(IPC_INVOKE.alertsList, emptyArgsSchema, () => deps.alerts.getSnapshot());
  handle(IPC_INVOKE.alertsSaveRule, alertRuleInputSchema, (input) => deps.alerts.saveRule(input));
  handle(IPC_INVOKE.alertsToggleRule, alertToggleArgsSchema, ({ id, enabled }) =>
    deps.alerts.toggleRule(id, enabled)
  );
  handle(IPC_INVOKE.alertsDeleteRule, alertDeleteArgsSchema, ({ id }) => ({
    deleted: deps.alerts.deleteRule(id)
  }));
  handle(IPC_INVOKE.alertsClearEvents, emptyArgsSchema, () => {
    deps.alerts.clearEvents();
    return { cleared: true };
  });

  handle(IPC_INVOKE.protectionsCheck, emptyArgsSchema, () => deps.protections.check());

  handle(IPC_INVOKE.protectionsOpenSettings, openWindowsSettingsArgsSchema, async ({ uri }) => {
    await shell.openExternal(uri);
    return { opened: true };
  });

  handle(IPC_INVOKE.supportBundlePreview, supportBundleOptionsSchema, (opts) =>
    deps.supportBundle.buildPreview(opts)
  );

  handle(IPC_INVOKE.supportBundleExport, supportBundleOptionsSchema, async (opts) => {
    const win = deps.getMainWindow();
    const preview = await deps.supportBundle.buildPreview(opts);
    const dialogOpts = {
      title: 'Escolher pasta para salvar o Pacote de Suporte do CoreShift',
      properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>
    };
    const res = win ? await dialog.showOpenDialog(win, dialogOpts) : await dialog.showOpenDialog(dialogOpts);
    if (res.canceled || !res.filePaths[0]) {
      return { saved: false, directory: null, filesWritten: [] };
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const targetDir = join(res.filePaths[0], `coreshift-suporte-${stamp}`);
    await mkdir(targetDir, { recursive: true });
    const filesWritten: string[] = [];
    for (const f of preview.files) {
      const fullPath = join(targetDir, f.name);
      await writeFile(fullPath, f.content, 'utf8');
      filesWritten.push(f.name);
    }
    deps.logger.info('support-bundle', `Pacote de suporte salvo localmente (${filesWritten.length} arquivos)`, {
      redacted: opts.redactSensitiveData,
      redactions: preview.redactionStats.totalRedactions
    });
    return { saved: true, directory: targetDir, filesWritten };
  });

  // ---------------- Gerenciamento do Windows (v0.3.0) ----------------
  handle(IPC_INVOKE.processesList, emptyArgsSchema, () => deps.processes.list(250));
  handle(IPC_INVOKE.processesTerminate, processTerminateArgsSchema, ({ pid, name }) =>
    deps.processes.terminate(pid, name)
  );
  handle(IPC_INVOKE.servicesList, emptyArgsSchema, () => deps.services.list());
  handle(IPC_INVOKE.servicesControl, serviceControlArgsSchema, ({ name, action }) =>
    deps.services.control(name, action)
  );
  handle(IPC_INVOKE.startupList, emptyArgsSchema, () => deps.startup.list());
  handle(IPC_INVOKE.startupToggle, startupToggleArgsSchema, ({ name, origin, enabled }) =>
    deps.startup.setEnabled(name, origin, enabled)
  );
  handle(IPC_INVOKE.appsList, emptyArgsSchema, () => deps.apps.list());
  handle(IPC_INVOKE.appsResolveIcon, appResolveIconArgsSchema, async ({ id }) => ({
    dataUrl: await deps.apps.resolveIcon(id)
  }));
  handle(IPC_INVOKE.appsRemoveAppx, appRemoveAppxArgsSchema, ({ name, packageFullName }) =>
    deps.apps.removeAppx(name, packageFullName)
  );
  handle(IPC_INVOKE.debloatInventory, emptyArgsSchema, () => deps.apps.getDebloatInventory());
  handle(IPC_INVOKE.debloatQueueState, emptyArgsSchema, () => deps.apps.getDebloatQueueState());
  handle(IPC_INVOKE.debloatBatchStopAfterCurrent, emptyArgsSchema, () =>
    deps.apps.stopDebloatBatchAfterCurrent()
  );
  handle(IPC_INVOKE.debloatRemoveElevated, debloatRemoveElevatedArgsSchema, async ({ scope, name, targetId }) => {
    const res = await deps.apps.removeElevatedDebloatItem(scope, name, targetId);
    deps.db.recordOperation({
      id: `debloat-elev-${Date.now()}`,
      ts: Date.now(),
      kind: 'apply',
      optimizationIds: [`debloat:${scope}:${targetId}`],
      summary: `Debloat elevado (${scope}): ${name} (${targetId})${res.rebootRequired ? ' — reinicialização pendente' : ''}`
    });
    return res;
  });
  handle(IPC_INVOKE.debloatBatchStart, debloatBatchStartArgsSchema, ({ targets }) =>
    deps.apps.startDebloatBatch(targets, (finalState) => {
      const removed = finalState.items.filter((i) => i.status === 'removed');
      const failed = finalState.items.filter((i) => i.status === 'failed');
      const blocked = finalState.items.filter((i) => i.status === 'blocked-protected');
      const skipped = finalState.items.filter((i) => i.status === 'not-started');
      deps.db.recordOperation({
        id: finalState.runId ?? `debloat-${Date.now()}`,
        ts: finalState.finishedAt ?? Date.now(),
        kind: 'apply',
        optimizationIds: removed.map((i) => `debloat:${i.name}`),
        summary: `Debloat seletivo (usuário atual): ${removed.length} removido(s), ${failed.length} falha(s), ${blocked.length} protegido(s), ${skipped.length} não iniciado(s)`
      });
    })
  );

  deps.apps.subscribeDebloatQueue((state) => {
    const win = deps.getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_EVENTS.debloatQueueChanged, state);
    }
  });
  handle(IPC_INVOKE.cleanupScan, emptyArgsSchema, () => deps.cleanup.scan());
  handle(IPC_INVOKE.cleanupPreparePlan, cleanupPreparePlanArgsSchema, (args) =>
    deps.cleanup.preparePlan(args)
  );
  handle(IPC_INVOKE.cleanupExecute, cleanupExecuteArgsSchema, (args) =>
    'planId' in args
      ? deps.cleanup.executePlan(args.planId, args.confirmed)
      : deps.cleanup.execute(args.categories)
  );

  // ---------------- Deep Clean (Etapa 2 — Varredura em leitura) ----------------
  handle(IPC_INVOKE.deepCleanCatalog, emptyArgsSchema, () => deps.deepClean.getCatalog());
  handle(IPC_INVOKE.deepCleanVolumes, emptyArgsSchema, () => deps.deepClean.listVolumes());
  handle(IPC_INVOKE.deepCleanScanStart, deepCleanScanStartArgsSchema, (args) =>
    deps.deepClean.startScan({
      mode: args?.mode ?? 'quick',
      ruleIds: args?.ruleIds,
      volumeIds: args?.volumeIds
    })
  );
  handle(IPC_INVOKE.deepCleanScanCancel, deepCleanSessionIdArgsSchema, ({ sessionId }) =>
    deps.deepClean.cancelScan(sessionId)
  );
  handle(IPC_INVOKE.deepCleanScanStatus, deepCleanSessionIdArgsSchema, ({ sessionId }) =>
    deps.deepClean.getStatus(sessionId)
  );
  handle(IPC_INVOKE.deepCleanScanPage, deepCleanScanPageArgsSchema, (req) => deps.deepClean.getPage(req));
  handle(IPC_INVOKE.deepCleanEligibleIds, deepCleanEligibleIdsArgsSchema, (req) =>
    deps.deepClean.getEligibleSafeIds(req)
  );
  handle(IPC_INVOKE.deepCleanSelectionSummary, deepCleanSelectionSummaryArgsSchema, (req) =>
    deps.deepClean.summarizeSelection(req)
  );
  handle(IPC_INVOKE.deepCleanExportPreview, deepCleanSessionIdArgsSchema, async ({ sessionId }) => {
    const win = deps.getMainWindow();
    const { json, candidateCount } = deps.deepClean.formatSanitizedExport(sessionId);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const defaultName = `coreshift-deep-clean-preview-${stamp}.json`;
    const saveOpts = {
      title: 'Exportar prévia sanitizada do Deep Clean — CoreShift',
      defaultPath: join(app.getPath('documents'), defaultName),
      filters: [{ name: 'JSON (*.json)', extensions: ['json'] }]
    };
    const res = win ? await dialog.showSaveDialog(win, saveOpts) : await dialog.showSaveDialog(saveOpts);
    if (res.canceled || !res.filePath) {
      return { saved: false, path: null, candidateCount };
    }
    await mkdir(dirname(res.filePath), { recursive: true });
    await writeFile(res.filePath, json, 'utf8');
    deps.logger.info('deep-clean', `Prévia sanitizada exportada (${candidateCount} candidatos)`);
    return { saved: true, path: res.filePath, candidateCount };
  });

  deps.deepClean.subscribeProgress((session) => {
    const win = deps.getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_EVENTS.deepCleanScanProgress, session);
    }
  });

  // ---------------- Deep Clean (Etapa 3 — Execução confirmada e Quarentena) ----------------
  handle(IPC_INVOKE.deepCleanPlanCreate, deepCleanPlanCreateArgsSchema, ({ sessionId, candidateIds }) =>
    deps.deepClean.createExecutionPlan(sessionId, candidateIds)
  );
  handle(
    IPC_INVOKE.deepCleanPlanExecute,
    deepCleanPlanExecuteArgsSchema,
    ({ planId, useQuarantine, confirmedIrreversible, confirmedElevatedRisk, confirmedPlanDigest }) =>
      deps.deepClean.executePlan(
        planId,
        { useQuarantine, confirmedIrreversible, confirmedElevatedRisk, confirmedPlanDigest },
        (report) => {
      deps.db.recordOperation({
        id: report.planId,
        ts: report.finishedAt ?? Date.now(),
        kind: 'apply',
        optimizationIds: [`deep-clean:${useQuarantine ? 'quarantine' : 'delete'}`],
        summary: `Deep Clean (${useQuarantine ? 'quarentena' : 'exclusão'}): ${report.counts.quarantined} em quarentena, ${report.counts.deleted} excluído(s), ${report.counts.skipped} ignorado(s), ${report.counts.failed} falha(s)`
      });
    })
  );
  handle(IPC_INVOKE.deepCleanPlanStopAfterCurrent, deepCleanPlanIdArgsSchema, ({ planId }) =>
    deps.deepClean.stopPlanAfterCurrent(planId)
  );
  handle(IPC_INVOKE.deepCleanQuarantineList, emptyArgsSchema, () => deps.deepClean.listQuarantine());
  handle(IPC_INVOKE.deepCleanQuarantineRestore, deepCleanQuarantineRestoreArgsSchema, ({ id, overwrite }) =>
    deps.deepClean.restoreQuarantineItem(id, overwrite)
  );
  handle(IPC_INVOKE.deepCleanQuarantinePurge, deepCleanQuarantinePurgeArgsSchema, ({ id }) =>
    deps.deepClean.purgeQuarantineItem(id)
  );
  handle(IPC_INVOKE.deepCleanWindowsOfficialStatus, emptyArgsSchema, () =>
    deps.windowsOfficialClean.getDiagnostics()
  );
  handle(
    IPC_INVOKE.deepCleanWindowsOfficialRun,
    deepCleanWindowsOfficialRunArgsSchema,
    async ({ actionId, confirmedIrreversible }) => {
      const res = await deps.windowsOfficialClean.runAction(actionId, confirmedIrreversible);
      deps.db.recordOperation({
        id: `dc-win-${Date.now()}`,
        ts: res.executedAt,
        kind: 'apply',
        optimizationIds: [`deep-clean:official:${actionId}`],
        summary: `Deep Clean oficial (${actionId}): ${res.summary}`
      });
      return res;
    }
  );
  handle(IPC_INVOKE.deepCleanExternalStatus, emptyArgsSchema, () => deps.deepClean.getExternalCatalogStatus());
  handle(IPC_INVOKE.deepCleanExternalToggle, deepCleanExternalToggleArgsSchema, ({ enabled }) =>
    deps.deepClean.setExternalCatalogEnabled(enabled)
  );
  handle(IPC_INVOKE.deepCleanExternalImport, emptyArgsSchema, async () => {
    const win = deps.getMainWindow();
    const openOpts = {
      title: 'Importar catálogo declarativo Winapp2 (.ini) — CoreShift',
      properties: ['openFile'] as Array<'openFile'>,
      filters: [{ name: 'Catálogo Winapp2 (*.ini)', extensions: ['ini'] }]
    };
    const res = win ? await dialog.showOpenDialog(win, openOpts) : await dialog.showOpenDialog(openOpts);
    if (res.canceled || !res.filePaths[0]) {
      return { imported: false, status: deps.deepClean.getExternalCatalogStatus() };
    }
    const filePath = res.filePaths[0];
    const rawIni = await readFile(filePath, 'utf8');
    const status = deps.deepClean.importExternalWinapp2(rawIni, filePath.split(/[\\/]/).pop() ?? 'winapp2.ini');
    return { imported: true, status };
  });

  // ---------------- Análise de Armazenamento (Etapa 5 — Somente Leitura) ----------------
  handle(IPC_INVOKE.storageAnalysisPickRoot, emptyArgsSchema, async () => {
    const win = deps.getMainWindow();
    const opts = {
      title: 'Selecionar pasta ou volume para Análise de Armazenamento — CoreShift',
      properties: ['openDirectory'] as Array<'openDirectory'>
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || !res.filePaths[0]) return { selected: false, rootPath: null };
    return { selected: true, rootPath: res.filePaths[0] };
  });
  handle(IPC_INVOKE.storageAnalysisStart, storageAnalysisStartArgsSchema, (args) =>
    deps.storageAnalyzer.startAnalysis(args)
  );
  handle(IPC_INVOKE.storageAnalysisCancel, storageAnalysisIdArgsSchema, ({ analysisId }) =>
    deps.storageAnalyzer.cancelAnalysis(analysisId)
  );
  handle(IPC_INVOKE.storageAnalysisStatus, storageAnalysisIdArgsSchema, ({ analysisId }) =>
    deps.storageAnalyzer.getStatus(analysisId)
  );
  handle(IPC_INVOKE.storageAnalysisExport, storageAnalysisIdArgsSchema, async ({ analysisId }) => {
    const win = deps.getMainWindow();
    const { json } = deps.storageAnalyzer.formatSanitizedExport(analysisId);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const saveOpts = {
      title: 'Exportar Análise de Armazenamento sanitizada — CoreShift',
      defaultPath: join(app.getPath('documents'), `coreshift-storage-analysis-${stamp}.json`),
      filters: [{ name: 'JSON (*.json)', extensions: ['json'] }]
    };
    const res = win ? await dialog.showSaveDialog(win, saveOpts) : await dialog.showSaveDialog(saveOpts);
    if (res.canceled || !res.filePath) return { saved: false, path: null };
    await mkdir(dirname(res.filePath), { recursive: true });
    await writeFile(res.filePath, json, 'utf8');
    deps.logger.info('deep-clean', `Análise de armazenamento sanitizada exportada para ${res.filePath}`);
    return { saved: true, path: res.filePath };
  });

  deps.storageAnalyzer.subscribeProgress((report) => {
    const win = deps.getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_EVENTS.storageAnalysisProgress, report);
    }
  });

  deps.deepClean.subscribeExecProgress((report) => {
    const win = deps.getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_EVENTS.deepCleanExecProgress, report);
    }
  });

  // ---------------- Modo Gaming (v0.4.0) ----------------
  handle(IPC_INVOKE.gamingStatus, emptyArgsSchema, () => deps.gaming.getStatus());
  handle(IPC_INVOKE.gamingSetPowerPlan, gamingSetPowerPlanArgsSchema, ({ guid }) =>
    deps.gaming.setPowerPlan(guid)
  );
  handle(IPC_INVOKE.gamingRestorePowerPlan, emptyArgsSchema, () =>
    deps.gaming.restorePreviousPowerPlan()
  );
  handle(IPC_INVOKE.gamingSaveProfile, gamingSaveProfileArgsSchema, (input) =>
    deps.gaming.saveGameProfile(input)
  );
  handle(IPC_INVOKE.gamingDeleteProfile, gamingDeleteProfileArgsSchema, ({ gameId }) => ({
    deleted: deps.gaming.deleteGameProfile(gameId)
  }));

  // ==================== Rede e Internet (v0.5.0) ====================
  handle(IPC_INVOKE.networkInfo, emptyArgsSchema, () => deps.network.getInfo());
  handle(IPC_INVOKE.networkPing, networkPingArgsSchema, ({ target, count }) =>
    deps.network.pingTest(target, count)
  );
  handle(IPC_INVOKE.networkFlushDns, emptyArgsSchema, () => deps.network.flushDns());
  handle(IPC_INVOKE.networkExport, networkExportArgsSchema, async (args) => {
    const win = deps.getMainWindow();
    const report = await deps.network.getInfo();
    const json = deps.network.formatExportJson(report, args?.redactSensitive ?? true);
    const defaultName = `coreshift-network-${new Date().toISOString().slice(0, 10)}.json`;
    const saveOpts = {
      title: 'Exportar configurações de rede — CoreShift',
      defaultPath: join(app.getPath('documents'), defaultName),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    };
    const res = win ? await dialog.showSaveDialog(win, saveOpts) : await dialog.showSaveDialog(saveOpts);
    if (res.canceled || !res.filePath) return { saved: false, path: null };
    await mkdir(dirname(res.filePath), { recursive: true });
    await writeFile(res.filePath, json, 'utf8');
    deps.logger.info('network', `Configurações de rede exportadas para ${res.filePath}`);
    return { saved: true, path: res.filePath };
  });

  // ==================== Ferramentas do Sistema (v0.5.0) ====================
  handle(IPC_INVOKE.toolsOpenUri, toolsOpenUriArgsSchema, async ({ uri }) => {
    await shell.openExternal(uri);
    return { opened: true };
  });
  handle(IPC_INVOKE.toolsCheckTrim, emptyArgsSchema, () => deps.tools.checkTrim());
  handle(IPC_INVOKE.toolsIntegrityCheck, toolsIntegrityCheckArgsSchema, ({ kind }) =>
    deps.tools.runIntegrityCheck(kind)
  );
  handle(IPC_INVOKE.toolsRestartExplorer, toolsRestartExplorerArgsSchema, () =>
    deps.tools.restartExplorer()
  );

  // ==================== Benchmarks (v0.5.0) ====================
  handle(IPC_INVOKE.benchmarksList, emptyArgsSchema, () => deps.benchmarks.listRuns(50));
  handle(IPC_INVOKE.benchmarksRun, benchmarksRunArgsSchema, ({ kind, label }) =>
    deps.benchmarks.runBenchmark(kind, label)
  );
  handle(IPC_INVOKE.benchmarksDelete, benchmarksDeleteArgsSchema, ({ id }) => ({
    deleted: deps.benchmarks.deleteRun(id)
  }));

  // ==================== Instalar Aplicativos Essenciais (WinGet) ====================
  handle(IPC_INVOKE.essentialsCatalog, emptyArgsSchema, () => deps.essentials.getCatalogStatus());
  handle(IPC_INVOKE.essentialsQueueState, emptyArgsSchema, () => deps.essentials.getQueueState());
  handle(IPC_INVOKE.essentialsStart, essentialsStartArgsSchema, ({ ids, confirmed }) =>
    deps.essentials.startQueue(ids, confirmed)
  );
  handle(IPC_INVOKE.essentialsStopAfterCurrent, emptyArgsSchema, () =>
    deps.essentials.requestStopAfterCurrent()
  );

  // ==================== Drivers de Vídeo (AMD / NVIDIA) ====================
  handle(IPC_INVOKE.gpuDriversStatus, gpuDriversStatusArgsSchema, (args) =>
    deps.gpuDrivers.getStatus(Boolean(args?.forceRefresh))
  );
  handle(IPC_INVOKE.gpuDriversJobState, emptyArgsSchema, () => deps.gpuDrivers.getJobState());
  handle(IPC_INVOKE.gpuDriversStartOffer, gpuDriversStartOfferArgsSchema, ({ gpuId, offerId, confirmed }) =>
    deps.gpuDrivers.startOffer(gpuId, offerId, confirmed)
  );

  // ==================== Atualizar Aplicativos (WinGet) ====================
  handle(IPC_INVOKE.appUpdatesScan, emptyArgsSchema, () => deps.appUpdates.scanUpgrades());
  handle(IPC_INVOKE.appUpdatesQueueState, emptyArgsSchema, () => deps.appUpdates.getQueueState());
  handle(IPC_INVOKE.appUpdatesStart, appUpdatesStartArgsSchema, ({ offerTokens, confirmed }) =>
    deps.appUpdates.startQueue(offerTokens, confirmed)
  );
  handle(IPC_INVOKE.appUpdatesStopAfterCurrent, emptyArgsSchema, () =>
    deps.appUpdates.requestStopAfterCurrent()
  );

  // ==================== Manutenção do Sistema ====================
  handle(IPC_INVOKE.maintenanceEnv, emptyArgsSchema, () => deps.maintenance.getEnvironmentInfo());
  handle(IPC_INVOKE.maintenancePrepareTempPlan, maintenancePrepareTempPlanArgsSchema, (args) =>
    deps.maintenance.prepareTempCleanupPlan(args.tempScopes, args.scanId)
  );
  handle(IPC_INVOKE.maintenanceQueueState, emptyArgsSchema, () => deps.maintenance.getQueueState());
  handle(IPC_INVOKE.maintenanceStart, maintenanceStartArgsSchema, (req) => deps.maintenance.startMaintenance(req));
  handle(IPC_INVOKE.maintenanceStopAfterCurrent, emptyArgsSchema, () =>
    deps.maintenance.requestStopAfterCurrent()
  );
  handle(IPC_INVOKE.maintenanceExportLog, emptyArgsSchema, async () => {
    const win = deps.getMainWindow();
    const text = deps.maintenance.exportLogText();
    const defaultName = `coreshift-manutencao-${new Date().toISOString().slice(0, 10)}.txt`;
    const saveOpts = {
      title: 'Exportar log de Manutenção do Sistema — CoreShift',
      defaultPath: join(app.getPath('documents'), defaultName),
      filters: [{ name: 'Texto', extensions: ['txt'] }]
    };
    const res = win ? await dialog.showSaveDialog(win, saveOpts) : await dialog.showSaveDialog(saveOpts);
    if (res.canceled || !res.filePath) return { saved: false, path: null };
    await mkdir(dirname(res.filePath), { recursive: true });
    await writeFile(res.filePath, text, 'utf8');
    deps.logger.info('maintenance', `Log de manutenção exportado para ${res.filePath}`);
    return { saved: true, path: res.filePath };
  });

  // ==================== Central de Drivers (Periféricos & Placa-mãe) ====================
  handle(IPC_INVOKE.driversCenterScan, driversCenterScanArgsSchema, (args) =>
    deps.driversCenter.scan(args)
  );
  handle(IPC_INVOKE.driversCenterCancelDiscovery, emptyArgsSchema, () =>
    deps.driversCenter.cancelDiscovery()
  );
  handle(IPC_INVOKE.driversCenterQueueState, emptyArgsSchema, () => deps.driversCenter.getQueueState());
  handle(IPC_INVOKE.driversCenterStart, driversCenterStartArgsSchema, (req) =>
    deps.driversCenter.startQueue(req)
  );
  handle(IPC_INVOKE.driversCenterStopAfterCurrent, emptyArgsSchema, () =>
    deps.driversCenter.requestStopAfterCurrent()
  );
  handle(IPC_INVOKE.driversCenterConfirmModel, driversCenterConfirmModelArgsSchema, ({ instanceId, modelId }) =>
    deps.driversCenter.confirmDeviceModel(instanceId, modelId)
  );
  handle(
    IPC_INVOKE.driversCenterConfirmBoardRevision,
    driversCenterConfirmBoardRevisionArgsSchema,
    ({ revision }) => deps.driversCenter.confirmBoardRevision(revision)
  );
  handle(IPC_INVOKE.driversCenterExportLog, emptyArgsSchema, async () => {
    const win = deps.getMainWindow();
    const content = deps.driversCenter.exportScanLog(app.getVersion());
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const defaultName = `coreshift-drivers-${stamp}.log`;
    const saveOpts = {
      title: 'Exportar log de diagnóstico de drivers — CoreShift',
      defaultPath: join(app.getPath('documents'), defaultName),
      filters: [{ name: 'Log JSON Lines (.log)', extensions: ['log'] }]
    };
    const res = win ? await dialog.showSaveDialog(win, saveOpts) : await dialog.showSaveDialog(saveOpts);
    if (res.canceled || !res.filePath) return { saved: false, path: null };
    await mkdir(dirname(res.filePath), { recursive: true });
    await writeFile(res.filePath, content, 'utf8');
    deps.logger.info('drivers-center', `Log de varredura de drivers exportado para ${res.filePath}`);
    return { saved: true, path: res.filePath };
  });
  handle(IPC_INVOKE.driversCenterIgnoreVersion, driversCenterDeviceOfferArgsSchema, ({ deviceId, offerId }) =>
    deps.driversCenter.ignoreOfferVersion(deviceId, offerId)
  );
  handle(IPC_INVOKE.driversCenterUnignoreVersion, driversCenterDeviceOfferArgsSchema, ({ deviceId, offerId }) =>
    deps.driversCenter.unignoreOfferVersion(deviceId, offerId)
  );
  handle(IPC_INVOKE.driversCenterOpenOfferUrl, driversCenterDeviceOfferArgsSchema, ({ deviceId, offerId }) =>
    deps.driversCenter.openOfferUrl(deviceId, offerId)
  );
  handle(IPC_INVOKE.driversCenterListBackups, emptyArgsSchema, () => deps.driversCenter.listBackups());
  handle(IPC_INVOKE.driversCenterOpenBackup, driversCenterBackupIdArgsSchema, async ({ backupId }) => {
    const rec = deps.driversCenter.getBackupRecord(backupId);
    if (!rec) return { opened: false, path: null };
    const err = await shell.openPath(rec.backupPath);
    return { opened: err === '', path: rec.backupPath };
  });
  handle(
    IPC_INVOKE.driversCenterRemoveBackup,
    driversCenterRemoveBackupArgsSchema,
    ({ backupId, confirmed }) => deps.driversCenter.removeBackup(backupId, confirmed)
  );
}
