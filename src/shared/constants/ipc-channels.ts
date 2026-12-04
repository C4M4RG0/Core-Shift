/**
 * Lista fechada de canais IPC. Qualquer canal fora desta lista é rejeitado
 * tanto no preload quanto no processo principal.
 */
export const IPC_INVOKE = {
  appInfo: 'app:info',
  appResourceUsage: 'app:resource-usage',
  appSelfProfile: 'app:self-profile',
  appSelfProfileReset: 'app:self-profile-reset',
  appSetAutostart: 'app:set-autostart',
  appOpenExternal: 'app:open-external',
  appOpenLogsFolder: 'app:open-logs-folder',
  systemInfo: 'system:info',
  systemRefresh: 'system:refresh',
  monitorHistory: 'monitor:history',
  memoryDetails: 'memory:details',
  cpuDetails: 'cpu:details',
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  optimizationsList: 'optimizations:list',
  optimizationsProfiles: 'optimizations:profiles',
  optimizationsDetect: 'optimizations:detect',
  optimizationsSimulate: 'optimizations:simulate',
  optimizationsApply: 'optimizations:apply',
  backupList: 'backup:list',
  backupGet: 'backup:get',
  backupCompare: 'backup:compare',
  backupRevert: 'backup:revert',
  backupExport: 'backup:export',
  backupImport: 'backup:import',
  logsList: 'logs:list',
  operationsList: 'operations:list',
  reliabilityQuery: 'reliability:query',
  reliabilityExportPreview: 'reliability:export-preview',
  reliabilityExportSave: 'reliability:export-save',
  inventoryCapture: 'inventory:capture',
  inventoryList: 'inventory:list',
  inventoryCompare: 'inventory:compare',
  inventoryDelete: 'inventory:delete',
  updatesDriversQuery: 'updates-drivers:query',
  updatesDriversCompare: 'updates-drivers:compare',
  batterySleepQuery: 'battery-sleep:query',
  alertsList: 'alerts:list',
  alertsSaveRule: 'alerts:save-rule',
  alertsToggleRule: 'alerts:toggle-rule',
  alertsDeleteRule: 'alerts:delete-rule',
  alertsClearEvents: 'alerts:clear-events',
  protectionsCheck: 'protections:check',
  protectionsOpenSettings: 'protections:open-settings',
  supportBundlePreview: 'support-bundle:preview',
  supportBundleExport: 'support-bundle:export',
  processesList: 'processes:list',
  processesTerminate: 'processes:terminate',
  servicesList: 'services:list',
  servicesControl: 'services:control',
  startupList: 'startup:list',
  startupToggle: 'startup:toggle',
  appsList: 'apps:list',
  appsRemoveAppx: 'apps:remove-appx',
  cleanupScan: 'cleanup:scan',
  cleanupExecute: 'cleanup:execute',
  gamingStatus: 'gaming:status',
  gamingSetPowerPlan: 'gaming:set-power-plan',
  gamingRestorePowerPlan: 'gaming:restore-power-plan',
  gamingSaveProfile: 'gaming:save-profile',
  gamingDeleteProfile: 'gaming:delete-profile'
} as const;

export const IPC_EVENTS = {
  monitorSample: 'monitor:sample',
  settingsChanged: 'settings:changed',
  navigate: 'app:navigate',
  alertEvent: 'alerts:event'
} as const;

export type IpcInvokeChannel = (typeof IPC_INVOKE)[keyof typeof IPC_INVOKE];
export type IpcEventChannel = (typeof IPC_EVENTS)[keyof typeof IPC_EVENTS];

export const ALL_INVOKE_CHANNELS: readonly string[] = Object.values(IPC_INVOKE);
export const ALL_EVENT_CHANNELS: readonly string[] = Object.values(IPC_EVENTS);
