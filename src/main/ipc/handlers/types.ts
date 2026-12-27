import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import type { z } from 'zod';
import type { IpcResult } from '@shared/types/app';
import type { HardwareCollector } from '@core/hardware/collector';
import type { SystemMonitor } from '@core/system-monitor/monitor';
import type { OptimizationEngine } from '@core/optimization-engine/engine';
import type { RegistryReader } from '@core/optimization-engine/registry-reader';
import type { BackupService } from '@core/backup/backup-service';
import type { CoreDatabase } from '@core/storage/database';
import type { SettingsStore } from '@core/storage/settings';
import type { AppLogger } from '@core/storage/logger';
import type { ReliabilityService } from '@core/diagnostics/reliability';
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
import type { DebloatSnapshotService } from '@core/windows-mgmt/debloat-snapshot-service';
import type { DebloatRestoreService } from '@core/windows-mgmt/debloat-restore-service';
import type { CleanupManager } from '@core/windows-mgmt/cleanup-manager';
import type { DeepCleanSessionController } from '@core/deep-clean/session-controller';
import type { WindowsOfficialCleanupService } from '@core/deep-clean/windows-official-actions';
import type { StorageAnalyzerService } from '@core/deep-clean/storage-analyzer';
import type { DuplicatesService } from '@core/duplicates/duplicates-service';
import type { DuplicateThumbnailService } from '@core/duplicates/thumbnail-service';
import type { DuplicatesRemovalService } from '@core/duplicates/duplicates-removal-service';
import type { GamingService } from '@core/gaming/gaming-service';
import type { NetworkService } from '@core/network/network-service';
import type { ToolsService } from '@core/tools/tools-service';
import type { BenchmarkService } from '@core/benchmarks/benchmark-service';
import type { EssentialsInstallerService } from '@core/windows-mgmt/essentials-installer';
import type { AppsUpdaterService } from '@core/windows-mgmt/apps-updater';
import type { GpuDriversService } from '@core/gpu-drivers/gpu-drivers-service';
import type { DriversCenterService } from '@core/drivers-center/drivers-center-service';
import type { SystemMaintenanceService } from '@core/tools/maintenance-service';
import { validateIpcSender } from '@main/security/policy';
import type { ActiveOperationsRegistry } from '@main/windows/active-operations';

export interface IpcDeps {
  activeOps: ActiveOperationsRegistry;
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
  debloatSnapshots: DebloatSnapshotService;
  debloatRestore: DebloatRestoreService;
  cleanup: CleanupManager;
  deepClean: DeepCleanSessionController;
  windowsOfficialClean: WindowsOfficialCleanupService;
  storageAnalyzer: StorageAnalyzerService;
  duplicates: DuplicatesService;
  duplicateThumbnails: DuplicateThumbnailService;
  duplicatesRemoval: DuplicatesRemovalService;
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

export type IpcHandleFn = <TSchema extends z.ZodTypeAny, TRes>(
  channel: string,
  schema: TSchema,
  fn: (args: z.infer<TSchema>, event: IpcMainInvokeEvent) => Promise<TRes> | TRes
) => void;

function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

function fail(code: string, message: string): IpcResult<never> {
  return { ok: false, error: { code, message } };
}

export function createIpcHandle(deps: IpcDeps): IpcHandleFn {
  return function handle<TSchema extends z.ZodTypeAny, TRes>(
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
  };
}
