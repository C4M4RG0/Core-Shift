import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC_EVENTS, IPC_INVOKE } from '@shared/constants/ipc-channels';
import type { AppInfo, AppSettings, IpcResult, LogEntry, LogLevel, OperationRecord, ProcessResourceUsage } from '@shared/types/app';
import type { DetectionResult, OptimizationDescriptor, SimulationPlan } from '@shared/types/optimization';
import type {
  ApplyExecutionReport,
  BackupSnapshotRecord,
  BackupSnapshotSummary,
  OptimizationProfile,
  RevertExecutionReport,
  SnapshotComparisonReport
} from '@shared/types/backup';
import type {
  ReliabilityExportOptions,
  ReliabilityQuery,
  ReliabilityReport
} from '@shared/types/reliability';
import type {
  InventoryCaptureSummary,
  InventoryComparisonReport
} from '@shared/types/inventory';
import type {
  DriverCaptureComparison,
  UpdatesDriversReport
} from '@shared/types/updates-drivers';
import type { BatterySleepReport } from '@shared/types/battery-sleep';
import type { AlertEventRecord, AlertRule, AlertRuleInput, AlertsSnapshot } from '@shared/types/alerts';
import type { ProtectionsReport } from '@shared/types/protections';
import type {
  SupportBundleExportResult,
  SupportBundleOptions,
  SupportBundlePreview
} from '@shared/types/support-bundle';
import type { SelfProfileReport } from '@shared/types/self-profile';
import type {
  DebloatRestoreQueueState,
  DebloatSnapshotComparisonReport,
  DebloatSnapshotRecord,
  DebloatSnapshotSummary
} from '@shared/types/debloat-backup';
import type {
  CleanupCategoryId,
  CleanupExecuteReport,
  CleanupExecutionPlanPreview,
  CleanupScanReport,
  DebloatBatchTarget,
  DebloatElevatedRemovalResult,
  DebloatElevatedScope,
  DebloatInventoryReport,
  DebloatQueueState,
  InstalledAppEntry,
  ProcessEntry,
  ServiceAction,
  ServiceEntry,
  StartupEntry,
  StartupOrigin
} from '@shared/types/management';
import type {
  EssentialAppId,
  EssentialCatalogReport,
  EssentialQueueState
} from '@shared/types/essentials';
import type { AppUpgradeQueueState, AppUpgradesScanReport } from '@shared/types/app-updates';
import type {
  MaintenanceEnvironmentInfo,
  MaintenanceQueueState,
  MaintenanceRunHistoryRecord,
  MaintenanceRunRequest,
  TempScopeId
} from '@shared/types/maintenance';
import type { GpuDriversStatusReport, GpuInstallJobState } from '@shared/types/gpu-drivers';
import type {
  DriverBackupRecord,
  DriverQueueStartRequest,
  DriverQueueState,
  DriversCenterScanReport
} from '@shared/types/drivers-center';
import type { GameProfile, GameProfileInput, GameProfileRemovalResult, GamingStatusReport } from '@shared/types/gaming';
import type {
  AllowedToolUri,
  BenchmarkKind,
  BenchmarkRunRecord,
  DnsFlushResult,
  IntegrityCheckKind,
  IntegrityCheckResult,
  NetworkInfoReport,
  PingTestResult,
  TrimStatusReport
} from '@shared/types/v050';
import type { WindowsSettingsUri } from '@shared/constants/app';
import type { CpuDetails, MemoryDetails, MonitorSample, SystemInfo } from '@shared/types/system';
import type {
  CheckFoldersResult,
  PickDuplicatesFolderResult,
  PickStorageRootResult,
  SaveFileDialogResult
} from '@shared/types/dialogs';
import type {
  DuplicatePageRequest,
  DuplicatePageResult,
  DuplicateRemovalBatchRecord,
  DuplicateRemovalBatchSummary,
  DuplicateRemovalExecutionResult,
  DuplicateRemovalMode,
  DuplicateRemovalPreview,
  DuplicateRestoreItemResult,
  DuplicateScanConfig,
  DuplicateScanProgress
} from '@shared/types/duplicates';
import type {
  DeepCleanEligibleIdsRequest,
  DeepCleanEligibleIdsResult,
  DeepCleanExecutionPlan,
  DeepCleanExecutionReport,
  DeepCleanExportResult,
  DeepCleanPurgeAllResult,
  DeepCleanQuarantineSummary,
  DeepCleanRestoreResult,
  DeepCleanRule,
  DeepCleanScanMode,
  DeepCleanScanPageRequest,
  DeepCleanScanPageResult,
  DeepCleanScanSession,
  DeepCleanSelectionSummary,
  DeepCleanSelectionSummaryRequest,
  DeepCleanVolumeInfo,
  ExternalCatalogStatus,
  StorageAnalysisReport,
  UnregisteredQuarantineFile,
  WindowsOfficialActionId,
  WindowsOfficialActionResult,
  WindowsOfficialDiagnostics
} from '@shared/types/deep-clean';

async function unwrap<T>(promise: Promise<IpcResult<T>>): Promise<T> {
  const res = await promise;
  if (!res.ok) {
    throw new Error(`[${res.error.code}] ${res.error.message}`);
  }
  return res.data;
}

const api = {
  app: {
    info: (): Promise<AppInfo> => unwrap(ipcRenderer.invoke(IPC_INVOKE.appInfo)),
    resourceUsage: (): Promise<ProcessResourceUsage[]> => unwrap(ipcRenderer.invoke(IPC_INVOKE.appResourceUsage)),
    selfProfile: (): Promise<SelfProfileReport> => unwrap(ipcRenderer.invoke(IPC_INVOKE.appSelfProfile)),
    resetSelfProfile: (): Promise<SelfProfileReport> => unwrap(ipcRenderer.invoke(IPC_INVOKE.appSelfProfileReset)),
    setAutostart: (enabled: boolean): Promise<{ autostart: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.appSetAutostart, { enabled })),
    openExternal: (url: string): Promise<{ opened: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.appOpenExternal, { url })),
    openLogsFolder: (): Promise<{ opened: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.appOpenLogsFolder)),
    copyText: (text: string): Promise<{ copied: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.clipboardWriteText, { text })),
    onNavigate: (handler: (route: string) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, route: string) => handler(route);
      ipcRenderer.on(IPC_EVENTS.navigate, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.navigate, listener);
    }
  },
  system: {
    info: (): Promise<SystemInfo> => unwrap(ipcRenderer.invoke(IPC_INVOKE.systemInfo)),
    refresh: (): Promise<SystemInfo> => unwrap(ipcRenderer.invoke(IPC_INVOKE.systemRefresh)),
    memoryDetails: (): Promise<MemoryDetails> => unwrap(ipcRenderer.invoke(IPC_INVOKE.memoryDetails)),
    cpuDetails: (): Promise<CpuDetails> => unwrap(ipcRenderer.invoke(IPC_INVOKE.cpuDetails))
  },
  monitor: {
    history: (): Promise<MonitorSample[]> => unwrap(ipcRenderer.invoke(IPC_INVOKE.monitorHistory)),
    onSample: (handler: (sample: MonitorSample) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, sample: MonitorSample) => handler(sample);
      ipcRenderer.on(IPC_EVENTS.monitorSample, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.monitorSample, listener);
    }
  },
  settings: {
    get: (): Promise<AppSettings> => unwrap(ipcRenderer.invoke(IPC_INVOKE.settingsGet)),
    update: (patch: Partial<AppSettings>): Promise<AppSettings> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.settingsUpdate, patch)),
    onChanged: (handler: (settings: AppSettings) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, settings: AppSettings) => handler(settings);
      ipcRenderer.on(IPC_EVENTS.settingsChanged, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.settingsChanged, listener);
    }
  },
  optimizations: {
    list: (): Promise<OptimizationDescriptor[]> => unwrap(ipcRenderer.invoke(IPC_INVOKE.optimizationsList)),
    profiles: (): Promise<OptimizationProfile[]> => unwrap(ipcRenderer.invoke(IPC_INVOKE.optimizationsProfiles)),
    detect: (ids?: string[]): Promise<DetectionResult[]> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.optimizationsDetect, ids ? { ids } : undefined)),
    simulate: (ids: string[]): Promise<SimulationPlan> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.optimizationsSimulate, { ids })),
    apply: (args: {
      ids: string[];
      confirmed: true;
      label?: string;
      sourceProfile?: string | null;
    }): Promise<ApplyExecutionReport> => unwrap(ipcRenderer.invoke(IPC_INVOKE.optimizationsApply, args))
  },
  backup: {
    list: (): Promise<BackupSnapshotSummary[]> => unwrap(ipcRenderer.invoke(IPC_INVOKE.backupList)),
    get: (id: string): Promise<BackupSnapshotRecord | null> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.backupGet, { id })),
    compare: (id: string): Promise<SnapshotComparisonReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.backupCompare, { id })),
    revert: (args: {
      snapshotId: string;
      optimizationId?: string;
      confirmed: true;
    }): Promise<RevertExecutionReport> => unwrap(ipcRenderer.invoke(IPC_INVOKE.backupRevert, args)),
    exportJson: (id: string): Promise<{ saved: boolean; path: string | null }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.backupExport, { id })),
    importJson: (): Promise<{ imported: boolean; snapshot: BackupSnapshotSummary | null }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.backupImport))
  },
  debloatSnapshots: {
    list: (): Promise<DebloatSnapshotSummary[]> => unwrap(ipcRenderer.invoke(IPC_INVOKE.debloatSnapshotsList)),
    get: (id: string): Promise<DebloatSnapshotRecord | null> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.debloatSnapshotsGet, { id })),
    compare: (id: string): Promise<DebloatSnapshotComparisonReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.debloatSnapshotsCompare, { id })),
    restore: (args: {
      snapshotId: string;
      itemId?: string;
      confirmed: true;
      acceptMsStoreTerms?: boolean;
    }): Promise<DebloatRestoreQueueState> => unwrap(ipcRenderer.invoke(IPC_INVOKE.debloatSnapshotsRestore, args)),
    getRestoreQueueState: (): Promise<DebloatRestoreQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.debloatSnapshotsRestoreState)),
    stopRestoreAfterCurrent: (): Promise<DebloatRestoreQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.debloatSnapshotsRestoreStop)),
    onRestoreQueueChanged: (cb: (state: DebloatRestoreQueueState) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, state: DebloatRestoreQueueState) => cb(state);
      ipcRenderer.on(IPC_EVENTS.debloatRestoreQueueChanged, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.debloatRestoreQueueChanged, listener);
    }
  },
  logs: {
    list: (opts?: { limit?: number; level?: LogLevel }): Promise<LogEntry[]> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.logsList, opts)),
    operations: (limit?: number): Promise<OperationRecord[]> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.operationsList, limit ? { limit } : undefined))
  },
  reliability: {
    query: (params: ReliabilityQuery): Promise<ReliabilityReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.reliabilityQuery, params)),
    exportPreview: (
      query: ReliabilityQuery,
      options: ReliabilityExportOptions
    ): Promise<{ text: string; totalGroups: number; totalEvents: number }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.reliabilityExportPreview, { query, options })),
    exportSave: (
      query: ReliabilityQuery,
      options: ReliabilityExportOptions
    ): Promise<{ saved: boolean; path: string | null }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.reliabilityExportSave, { query, options }))
  },
  inventory: {
    capture: (label?: string): Promise<InventoryCaptureSummary> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.inventoryCapture, label ? { label } : undefined)),
    list: (limit?: number): Promise<InventoryCaptureSummary[]> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.inventoryList, limit ? { limit } : undefined)),
    compare: (fromId: string, toId: string): Promise<InventoryComparisonReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.inventoryCompare, { fromId, toId })),
    remove: (id: string): Promise<{ deleted: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.inventoryDelete, { id }))
  },
  updatesDrivers: {
    query: (opts?: {
      maxUpdates?: number;
      maxDrivers?: number;
      failureWindowDays?: number;
    }): Promise<UpdatesDriversReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.updatesDriversQuery, opts)),
    compareCaptures: (fromId: string, toId: string): Promise<DriverCaptureComparison> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.updatesDriversCompare, { fromId, toId }))
  },
  batterySleep: {
    query: (days?: number): Promise<BatterySleepReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.batterySleepQuery, days ? { days } : undefined))
  },
  alerts: {
    list: (): Promise<AlertsSnapshot> => unwrap(ipcRenderer.invoke(IPC_INVOKE.alertsList)),
    saveRule: (input: AlertRuleInput): Promise<AlertRule> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.alertsSaveRule, input)),
    toggleRule: (id: string, enabled: boolean): Promise<AlertRule> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.alertsToggleRule, { id, enabled })),
    deleteRule: (id: string): Promise<{ deleted: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.alertsDeleteRule, { id })),
    clearEvents: (): Promise<{ cleared: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.alertsClearEvents)),
    onEvent: (handler: (ev: AlertEventRecord) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, ev: AlertEventRecord) => handler(ev);
      ipcRenderer.on(IPC_EVENTS.alertEvent, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.alertEvent, listener);
    }
  },
  protections: {
    check: (): Promise<ProtectionsReport> => unwrap(ipcRenderer.invoke(IPC_INVOKE.protectionsCheck)),
    openSettings: (uri: WindowsSettingsUri): Promise<{ opened: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.protectionsOpenSettings, { uri }))
  },
  supportBundle: {
    preview: (options: SupportBundleOptions): Promise<SupportBundlePreview> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.supportBundlePreview, options)),
    exportLocal: (options: SupportBundleOptions): Promise<SupportBundleExportResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.supportBundleExport, options))
  },
  management: {
    listProcesses: (): Promise<ProcessEntry[]> => unwrap(ipcRenderer.invoke(IPC_INVOKE.processesList)),
    terminateProcess: (pid: number, name: string): Promise<{ terminated: boolean; message: string }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.processesTerminate, { pid, name, confirmed: true })),
    listServices: (): Promise<ServiceEntry[]> => unwrap(ipcRenderer.invoke(IPC_INVOKE.servicesList)),
    controlService: (name: string, action: ServiceAction): Promise<{ ok: boolean; message: string }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.servicesControl, { name, action, confirmed: true })),
    restoreServiceMode: (name: string): Promise<{ ok: boolean; restoredMode: string; message: string }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.servicesRestoreMode, { name, confirmed: true })),
    listStartup: (): Promise<StartupEntry[]> => unwrap(ipcRenderer.invoke(IPC_INVOKE.startupList)),
    toggleStartup: (name: string, origin: StartupOrigin, enabled: boolean): Promise<{ ok: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.startupToggle, { name, origin, enabled, confirmed: true })),
    listApps: (): Promise<InstalledAppEntry[]> => unwrap(ipcRenderer.invoke(IPC_INVOKE.appsList)),
    resolveAppIcon: (id: string): Promise<{ dataUrl: string | null }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.appsResolveIcon, { id })),
    removeAppx: (
      name: string,
      packageFullName: string
    ): Promise<{ removed: boolean; reinstallGuide: string | null }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.appsRemoveAppx, { name, packageFullName, confirmed: true })),
    getDebloatInventory: (): Promise<DebloatInventoryReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.debloatInventory)),
    getDebloatQueueState: (): Promise<DebloatQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.debloatQueueState)),
    startDebloatBatch: (targets: DebloatBatchTarget[]): Promise<DebloatQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.debloatBatchStart, { targets, confirmed: true })),
    stopDebloatBatchAfterCurrent: (): Promise<DebloatQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.debloatBatchStopAfterCurrent)),
    removeElevatedDebloatItem: (
      scope: DebloatElevatedScope,
      name: string,
      targetId: string
    ): Promise<DebloatElevatedRemovalResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.debloatRemoveElevated, { scope, name, targetId, confirmed: true })),
    onDebloatQueueChanged: (handler: (state: DebloatQueueState) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, state: DebloatQueueState) => handler(state);
      ipcRenderer.on(IPC_EVENTS.debloatQueueChanged, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.debloatQueueChanged, listener);
    },
    scanCleanup: (): Promise<CleanupScanReport> => unwrap(ipcRenderer.invoke(IPC_INVOKE.cleanupScan)),
    prepareCleanupPlan: (req: {
      scanId?: string;
      categories: CleanupCategoryId[];
    }): Promise<CleanupExecutionPlanPreview> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.cleanupPreparePlan, req)),
    executeCleanupPlan: (planId: string): Promise<CleanupExecuteReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.cleanupExecute, { planId, confirmed: true })),
    executeCleanup: (categories: CleanupCategoryId[]): Promise<CleanupExecuteReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.cleanupExecute, { categories, confirmed: true }))
  },
  deepClean: {
    getCatalog: (): Promise<{ version: string; rules: DeepCleanRule[] }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanCatalog)),
    listVolumes: (): Promise<DeepCleanVolumeInfo[]> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanVolumes)),
    startScan: (opts?: {
      mode?: DeepCleanScanMode;
      ruleIds?: string[];
      volumeIds?: string[];
    }): Promise<DeepCleanScanSession> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanScanStart, opts)),
    cancelScan: (sessionId: string): Promise<DeepCleanScanSession | null> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanScanCancel, { sessionId })),
    getStatus: (sessionId: string): Promise<DeepCleanScanSession | null> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanScanStatus, { sessionId })),
    getPage: (req: DeepCleanScanPageRequest): Promise<DeepCleanScanPageResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanScanPage, req)),
    getEligibleSafeIds: (req: DeepCleanEligibleIdsRequest): Promise<DeepCleanEligibleIdsResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanEligibleIds, req)),
    summarizeSelection: (req: DeepCleanSelectionSummaryRequest): Promise<DeepCleanSelectionSummary> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanSelectionSummary, req)),
    exportPreview: (sessionId: string): Promise<DeepCleanExportResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanExportPreview, { sessionId })),
    onScanProgress: (handler: (session: DeepCleanScanSession) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, session: DeepCleanScanSession) => handler(session);
      ipcRenderer.on(IPC_EVENTS.deepCleanScanProgress, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.deepCleanScanProgress, listener);
    },
    createPlan: (sessionId: string, candidateIds: string[]): Promise<DeepCleanExecutionPlan> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanPlanCreate, { sessionId, candidateIds })),
    executePlan: (
      planId: string,
      opts: {
        useQuarantine: boolean;
        confirmedIrreversible: boolean;
        confirmedElevatedRisk?: boolean;
        confirmedPlanDigest?: string;
      }
    ): Promise<DeepCleanExecutionReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanPlanExecute, { planId, ...opts, confirmed: true })),
    stopPlanAfterCurrent: (planId: string): Promise<DeepCleanExecutionReport | null> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanPlanStopAfterCurrent, { planId })),
    listQuarantine: (opts?: { page?: number; pageSize?: number }): Promise<DeepCleanQuarantineSummary> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanQuarantineList, opts)),
    listQuarantineOrphans: (): Promise<UnregisteredQuarantineFile[]> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanQuarantineOrphans)),
    restoreQuarantineItem: (id: string, overwrite = false): Promise<DeepCleanRestoreResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanQuarantineRestore, { id, overwrite })),
    purgeQuarantineItem: (id: string): Promise<{ purged: boolean; freedBytes: number }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanQuarantinePurge, { id, confirmed: true })),
    purgeAllQuarantineItems: (): Promise<DeepCleanPurgeAllResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanQuarantinePurgeAll, { confirmed: true })),
    getWindowsOfficialStatus: (): Promise<WindowsOfficialDiagnostics> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanWindowsOfficialStatus)),
    runWindowsOfficialAction: (actionId: WindowsOfficialActionId): Promise<WindowsOfficialActionResult> =>
      unwrap(
        ipcRenderer.invoke(IPC_INVOKE.deepCleanWindowsOfficialRun, {
          actionId,
          confirmedIrreversible: true,
          confirmed: true
        })
      ),
    getExternalCatalogStatus: (): Promise<ExternalCatalogStatus> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanExternalStatus)),
    importExternalCatalog: (): Promise<{ imported: boolean; status: ExternalCatalogStatus }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanExternalImport)),
    toggleExternalCatalog: (enabled: boolean): Promise<ExternalCatalogStatus> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.deepCleanExternalToggle, { enabled })),
    pickStorageRoot: (): Promise<PickStorageRootResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.storageAnalysisPickRoot)),
    startStorageAnalysis: (opts: {
      rootPath: string;
      olderThanDays?: number;
      maxDepth?: number;
      includeDuplicates?: boolean;
    }): Promise<StorageAnalysisReport> => unwrap(ipcRenderer.invoke(IPC_INVOKE.storageAnalysisStart, opts)),
    cancelStorageAnalysis: (analysisId: string): Promise<StorageAnalysisReport | null> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.storageAnalysisCancel, { analysisId })),
    getStorageAnalysisStatus: (analysisId: string): Promise<StorageAnalysisReport | null> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.storageAnalysisStatus, { analysisId })),
    exportStorageAnalysis: (analysisId: string): Promise<SaveFileDialogResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.storageAnalysisExport, { analysisId })),
    onStorageAnalysisProgress: (handler: (report: StorageAnalysisReport) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, report: StorageAnalysisReport) => handler(report);
      ipcRenderer.on(IPC_EVENTS.storageAnalysisProgress, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.storageAnalysisProgress, listener);
    },
    onExecProgress: (handler: (report: DeepCleanExecutionReport) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, report: DeepCleanExecutionReport) => handler(report);
      ipcRenderer.on(IPC_EVENTS.deepCleanExecProgress, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.deepCleanExecProgress, listener);
    }
  },
  duplicates: {
    pickFolder: (): Promise<PickDuplicatesFolderResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesPickFolder)),
    checkFolders: (paths: string[]): Promise<CheckFoldersResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesCheckFolders, { paths })),
    start: (config: DuplicateScanConfig): Promise<DuplicateScanProgress> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesStart, config)),
    cancel: (sessionId?: string): Promise<{ cancelled: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesCancel, sessionId ? { sessionId } : undefined)),
    status: (sessionId?: string): Promise<DuplicateScanProgress | null> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesStatus, sessionId ? { sessionId } : undefined)),
    getPage: (req: DuplicatePageRequest): Promise<DuplicatePageResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesPage, req)),
    getThumbnail: (sessionId: string, filePath: string, size = 128): Promise<{ dataUrl: string | null; kind: 'image' | 'icon' | 'none' }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesThumbnail, { sessionId, filePath, size })),
    openFile: (sessionId: string, filePath: string): Promise<{ opened: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesOpenFile, { sessionId, filePath })),
    showInFolder: (sessionId: string, filePath: string): Promise<{ shown: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesShowInFolder, { sessionId, filePath })),
    previewRemoval: (sessionId: string, fileIds: string[]): Promise<DuplicateRemovalPreview> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesRemovalPreview, { sessionId, fileIds })),
    remove: (args: {
      sessionId: string;
      fileIds: string[];
      mode: DuplicateRemovalMode;
      confirmed: true;
      confirmDifferentContent?: boolean;
    }): Promise<DuplicateRemovalExecutionResult> => unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesRemove, args)),
    listRemovals: (): Promise<DuplicateRemovalBatchSummary[]> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesRemovalsList)),
    getRemoval: (id: string): Promise<DuplicateRemovalBatchRecord | null> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesRemovalsGet, { id })),
    restoreRemovalItem: (args: {
      batchId: string;
      itemId: string;
      overwrite?: boolean;
      confirmed: true;
    }): Promise<DuplicateRestoreItemResult> => unwrap(ipcRenderer.invoke(IPC_INVOKE.duplicatesRemovalsRestore, args)),
    onProgress: (handler: (progress: DuplicateScanProgress) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, progress: DuplicateScanProgress) => handler(progress);
      ipcRenderer.on(IPC_EVENTS.duplicatesProgress, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.duplicatesProgress, listener);
    }
  },
  gaming: {
    status: (): Promise<GamingStatusReport> => unwrap(ipcRenderer.invoke(IPC_INVOKE.gamingStatus)),
    setPowerPlan: (guid: string): Promise<{ ok: boolean; activeGuid: string; previousGuid: string | null }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.gamingSetPowerPlan, { guid, confirmed: true })),
    restorePowerPlan: (): Promise<{ ok: boolean; restoredGuid: string }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.gamingRestorePowerPlan)),
    saveProfile: (input: GameProfileInput): Promise<GameProfile> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.gamingSaveProfile, input)),
    deleteProfile: (gameId: string): Promise<GameProfileRemovalResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.gamingDeleteProfile, { gameId }))
  },
  network: {
    info: (): Promise<NetworkInfoReport> => unwrap(ipcRenderer.invoke(IPC_INVOKE.networkInfo)),
    ping: (target: string, count = 4): Promise<PingTestResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.networkPing, { target, count })),
    flushDns: (): Promise<DnsFlushResult> => unwrap(ipcRenderer.invoke(IPC_INVOKE.networkFlushDns)),
    exportConfig: (redactSensitive = true): Promise<{ saved: boolean; path: string | null }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.networkExport, { redactSensitive }))
  },
  tools: {
    openUri: (uri: AllowedToolUri): Promise<{ opened: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.toolsOpenUri, { uri })),
    checkTrim: (): Promise<TrimStatusReport> => unwrap(ipcRenderer.invoke(IPC_INVOKE.toolsCheckTrim)),
    runIntegrityCheck: (kind: IntegrityCheckKind): Promise<IntegrityCheckResult> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.toolsIntegrityCheck, { kind })),
    restartExplorer: (): Promise<{ restarted: boolean; message: string }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.toolsRestartExplorer, { confirmed: true }))
  },
  benchmarks: {
    list: (): Promise<BenchmarkRunRecord[]> => unwrap(ipcRenderer.invoke(IPC_INVOKE.benchmarksList)),
    run: (kind: BenchmarkKind, label?: string): Promise<BenchmarkRunRecord> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.benchmarksRun, { kind, label })),
    remove: (id: string): Promise<{ deleted: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.benchmarksDelete, { id }))
  },
  essentials: {
    catalog: (): Promise<EssentialCatalogReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.essentialsCatalog)),
    queueState: (): Promise<EssentialQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.essentialsQueueState)),
    start: (ids: EssentialAppId[]): Promise<EssentialQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.essentialsStart, { ids, confirmed: true })),
    stopAfterCurrent: (): Promise<EssentialQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.essentialsStopAfterCurrent)),
    onQueueChanged: (handler: (state: EssentialQueueState) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, state: EssentialQueueState) => handler(state);
      ipcRenderer.on(IPC_EVENTS.essentialsQueueChanged, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.essentialsQueueChanged, listener);
    }
  },
  gpuDrivers: {
    status: (forceRefresh = false): Promise<GpuDriversStatusReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.gpuDriversStatus, { forceRefresh })),
    jobState: (): Promise<GpuInstallJobState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.gpuDriversJobState)),
    startOffer: (gpuId: string, offerId: string): Promise<GpuInstallJobState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.gpuDriversStartOffer, { gpuId, offerId, confirmed: true })),
    onJobChanged: (handler: (state: GpuInstallJobState) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, state: GpuInstallJobState) => handler(state);
      ipcRenderer.on(IPC_EVENTS.gpuDriversJobChanged, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.gpuDriversJobChanged, listener);
    }
  },
  appUpdates: {
    scan: (): Promise<AppUpgradesScanReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.appUpdatesScan)),
    queueState: (): Promise<AppUpgradeQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.appUpdatesQueueState)),
    start: (offerTokens: string[]): Promise<AppUpgradeQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.appUpdatesStart, { offerTokens, confirmed: true })),
    stopAfterCurrent: (): Promise<AppUpgradeQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.appUpdatesStopAfterCurrent)),
    onQueueChanged: (handler: (state: AppUpgradeQueueState) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, state: AppUpgradeQueueState) => handler(state);
      ipcRenderer.on(IPC_EVENTS.appUpdatesQueueChanged, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.appUpdatesQueueChanged, listener);
    }
  },
  maintenance: {
    env: (): Promise<MaintenanceEnvironmentInfo> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.maintenanceEnv)),
    prepareTempPlan: (req: {
      scanId?: string;
      tempScopes: TempScopeId[];
    }): Promise<CleanupExecutionPlanPreview> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.maintenancePrepareTempPlan, req)),
    queueState: (): Promise<MaintenanceQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.maintenanceQueueState)),
    start: (req: MaintenanceRunRequest): Promise<MaintenanceQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.maintenanceStart, req)),
    stopAfterCurrent: (): Promise<MaintenanceQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.maintenanceStopAfterCurrent)),
    exportLog: (): Promise<{ saved: boolean; path: string | null }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.maintenanceExportLog)),
    history: (limit?: number): Promise<MaintenanceRunHistoryRecord[]> =>
      unwrap(
        ipcRenderer.invoke(
          IPC_INVOKE.maintenanceHistory,
          limit !== undefined ? { limit } : undefined
        )
      ),
    unknownCount: (): Promise<{ count: number }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.maintenanceUnknownCount)),
    acknowledgeUnknown: (): Promise<{ acknowledgedAt: number }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.maintenanceAcknowledgeUnknown)),
    onQueueChanged: (handler: (state: MaintenanceQueueState) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, state: MaintenanceQueueState) => handler(state);
      ipcRenderer.on(IPC_EVENTS.maintenanceQueueChanged, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.maintenanceQueueChanged, listener);
    }
  },
  driversCenter: {
    scan: (opts?: { queryOnlineSources?: boolean; forceRefresh?: boolean }): Promise<DriversCenterScanReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.driversCenterScan, opts)),
    cancelDiscovery: (): Promise<{ canceled: boolean }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.driversCenterCancelDiscovery)),
    queueState: (): Promise<DriverQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.driversCenterQueueState)),
    start: (req: DriverQueueStartRequest): Promise<DriverQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.driversCenterStart, req)),
    stopAfterCurrent: (): Promise<DriverQueueState> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.driversCenterStopAfterCurrent)),
    confirmModel: (instanceId: string, modelId: string): Promise<DriversCenterScanReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.driversCenterConfirmModel, { instanceId, modelId })),
    confirmBoardRevision: (revision: string): Promise<DriversCenterScanReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.driversCenterConfirmBoardRevision, { revision })),
    exportLog: (): Promise<{ saved: boolean; path: string | null }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.driversCenterExportLog)),
    ignoreVersion: (deviceId: string, offerId: string): Promise<DriversCenterScanReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.driversCenterIgnoreVersion, { deviceId, offerId })),
    unignoreVersion: (deviceId: string, offerId: string): Promise<DriversCenterScanReport> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.driversCenterUnignoreVersion, { deviceId, offerId })),
    openOfferUrl: (deviceId: string, offerId: string): Promise<{ opened: boolean; url: string }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.driversCenterOpenOfferUrl, { deviceId, offerId })),
    listBackups: (): Promise<DriverBackupRecord[]> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.driversCenterListBackups)),
    openBackup: (backupId: string): Promise<{ opened: boolean; path: string | null }> =>
      unwrap(ipcRenderer.invoke(IPC_INVOKE.driversCenterOpenBackup, { backupId })),
    removeBackup: (
      backupId: string,
      confirmOriginal?: boolean
    ): Promise<{ removed: boolean; record: DriverBackupRecord | null; message: string }> =>
      unwrap(
        ipcRenderer.invoke(IPC_INVOKE.driversCenterRemoveBackup, {
          backupId,
          confirmed: true,
          ...(confirmOriginal ? { confirmOriginal: true } : {})
        })
      ),
    onQueueChanged: (handler: (state: DriverQueueState) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, state: DriverQueueState) => handler(state);
      ipcRenderer.on(IPC_EVENTS.driversCenterQueueChanged, listener);
      return () => ipcRenderer.removeListener(IPC_EVENTS.driversCenterQueueChanged, listener);
    }
  }
} as const;

contextBridge.exposeInMainWorld('coreshift', api);

export type CoreShiftApi = typeof api;
