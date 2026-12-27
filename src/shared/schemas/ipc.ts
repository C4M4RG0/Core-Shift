import { z } from 'zod';
import { ALLOWED_WINDOWS_SETTINGS_URIS, HISTORY_POINTS_OPTIONS, MONITOR_INTERVALS_MS } from '../constants/app';
import { ALLOWED_TOOL_URIS } from '../types/v050';

/**
 * Esquemas de validação dos parâmetros recebidos via IPC.
 * Todo handler do processo principal valida a entrada com um destes esquemas.
 */

export const clipboardWriteTextArgsSchema = z
  .object({
    text: z.string().min(1).max(1_048_576)
  })
  .strict();

export const optimizationIdSchema = z
  .string()
  .min(3)
  .max(96)
  .regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/, 'Identificador inválido');

export const optimizationIdListSchema = z.array(optimizationIdSchema).min(1).max(200);

export const detectArgsSchema = z
  .object({ ids: optimizationIdListSchema.optional() })
  .strict()
  .optional();

export const simulateArgsSchema = z.object({ ids: optimizationIdListSchema }).strict();

export const applyArgsSchema = z
  .object({
    ids: optimizationIdListSchema,
    confirmed: z.literal(true),
    label: z.string().max(120).optional(),
    sourceProfile: z.string().max(40).nullable().optional()
  })
  .strict();

export const snapshotIdSchema = z
  .string()
  .min(6)
  .max(96)
  .regex(/^snap-[a-zA-Z0-9-]+$/, 'ID de snapshot inválido');

export const backupGetArgsSchema = z.object({ id: snapshotIdSchema }).strict();

export const backupRevertArgsSchema = z
  .object({
    snapshotId: snapshotIdSchema,
    optimizationId: optimizationIdSchema.optional(),
    confirmed: z.literal(true)
  })
  .strict();

export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const settingsPatchSchema = z
  .object({
    theme: z.enum(['dark', 'light', 'system']),
    accent: hexColorSchema,
    monitorIntervalMs: z
      .number()
      .int()
      .refine((v) => (MONITOR_INTERVALS_MS as readonly number[]).includes(v), 'Intervalo não permitido'),
    historyPoints: z
      .number()
      .int()
      .refine((v) => (HISTORY_POINTS_OPTIONS as readonly number[]).includes(v), 'Histórico não permitido'),
    sidebarCollapsed: z.boolean(),
    closeToTray: z.boolean(),
    startMinimized: z.boolean(),
    reducedMotion: z.boolean(),
    backgroundAlertsEnabled: z.boolean()
  })
  .partial()
  .strict();

export const settingsFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    language: z.literal('pt-BR'),
    theme: z.enum(['dark', 'light', 'system']),
    accent: hexColorSchema,
    monitorIntervalMs: z.number().int().min(500).max(10000),
    historyPoints: z.number().int().min(30).max(600),
    sidebarCollapsed: z.boolean(),
    closeToTray: z.boolean(),
    startMinimized: z.boolean(),
    reducedMotion: z.boolean(),
    backgroundAlertsEnabled: z.boolean()
  })
  .strict();

export const autostartArgsSchema = z.object({ enabled: z.boolean() }).strict();

export const openExternalArgsSchema = z.object({ url: z.string().url().max(2048) }).strict();

export const logsListArgsSchema = z
  .object({
    limit: z.number().int().min(1).max(1000).default(200),
    level: z.enum(['debug', 'info', 'warn', 'error']).optional()
  })
  .strict()
  .optional();

export const operationsListArgsSchema = z
  .object({ limit: z.number().int().min(1).max(500).default(100) })
  .strict()
  .optional();

export const emptyArgsSchema = z.undefined().or(z.null()).or(z.object({}).strict());

export const reliabilityQuerySchema = z
  .object({
    days: z.number().int().min(1).max(30).default(14),
    category: z.enum(['all', 'app-crash', 'unexpected-shutdown', 'hardware-storage', 'other']).optional(),
    source: z.string().max(120).optional(),
    search: z.string().max(120).optional(),
    page: z.number().int().min(1).max(200).optional(),
    pageSize: z.number().int().min(5).max(100).optional()
  })
  .strict();

export const reliabilityExportOptionsSchema = z
  .object({
    includeComputerName: z.boolean(),
    includeMessages: z.boolean(),
    includeCorrelations: z.boolean(),
    includeSourceStatus: z.boolean(),
    maxGroups: z.number().int().min(1).max(100)
  })
  .strict();

export const reliabilityExportArgsSchema = z
  .object({
    query: reliabilityQuerySchema,
    options: reliabilityExportOptionsSchema
  })
  .strict();

export const inventoryCaptureIdSchema = z
  .string()
  .min(4)
  .max(96)
  .regex(/^inv-[a-zA-Z0-9-]+$/, 'ID de captura inválido');

export const inventoryCaptureArgsSchema = z
  .object({
    label: z.string().max(120).optional()
  })
  .strict()
  .optional();

export const inventoryListArgsSchema = z
  .object({
    limit: z.number().int().min(1).max(200).default(50)
  })
  .strict()
  .optional();

export const inventoryCompareArgsSchema = z
  .object({
    fromId: inventoryCaptureIdSchema,
    toId: inventoryCaptureIdSchema
  })
  .strict();

export const inventoryDeleteArgsSchema = z
  .object({
    id: inventoryCaptureIdSchema
  })
  .strict();

export const updatesDriversQueryArgsSchema = z
  .object({
    maxUpdates: z.number().int().min(10).max(200).optional(),
    maxDrivers: z.number().int().min(20).max(500).optional(),
    failureWindowDays: z.number().int().min(1).max(30).optional()
  })
  .strict()
  .optional();

export const batterySleepQueryArgsSchema = z
  .object({
    days: z.number().int().min(1).max(30).default(14)
  })
  .strict()
  .optional();

export const alertRuleIdSchema = z
  .string()
  .min(3)
  .max(96)
  .regex(/^rule-[a-zA-Z0-9-]+$/, 'ID de regra inválido');

export const alertRuleInputSchema = z
  .object({
    id: alertRuleIdSchema.optional(),
    name: z.string().min(2).max(120),
    metric: z.enum(['memory_pct', 'cpu_pct', 'disk_free_gb', 'thermal_c', 'reliability_failures']),
    enabled: z.boolean(),
    threshold: z.number().min(0).max(100000),
    minDurationSec: z.number().int().min(5).max(3600),
    cooldownSec: z.number().int().min(30).max(86400),
    target: z
      .string()
      .max(16)
      .regex(/^[A-Za-z]:$/, 'Volume inválido (ex.: C:)')
      .nullable()
      .optional()
  })
  .strict();

export const alertToggleArgsSchema = z
  .object({
    id: alertRuleIdSchema,
    enabled: z.boolean()
  })
  .strict();

export const alertDeleteArgsSchema = z
  .object({
    id: alertRuleIdSchema
  })
  .strict();

export const openWindowsSettingsArgsSchema = z
  .object({
    uri: z.enum(ALLOWED_WINDOWS_SETTINGS_URIS)
  })
  .strict();

export const supportBundleOptionsSchema = z
  .object({
    days: z.number().int().min(1).max(30).default(7),
    includeAppInfo: z.boolean(),
    includeSystemInfo: z.boolean(),
    includeRecentErrors: z.boolean(),
    includeReliabilityEvents: z.boolean(),
    includeInventoryDiff: z.boolean(),
    redactSensitiveData: z.boolean()
  })
  .strict();

export const processTerminateArgsSchema = z
  .object({
    pid: z.number().int().min(5).max(4194304),
    name: z.string().min(1).max(120),
    executablePath: z.string().max(512).nullable().optional(),
    startTimeIso: z.string().max(64).nullable().optional(),
    confirmed: z.literal(true)
  })
  .strict();

export const serviceControlArgsSchema = z
  .object({
    name: z.string().min(1).max(120).regex(/^[A-Za-z0-9_.\-$]+$/),
    action: z.enum(['start', 'stop', 'restart', 'set-manual', 'set-auto', 'set-auto-delayed', 'set-disabled']),
    confirmed: z.literal(true)
  })
  .strict();

export const serviceRestoreModeArgsSchema = z
  .object({
    name: z.string().min(1).max(120).regex(/^[A-Za-z0-9_.\-$]+$/),
    confirmed: z.literal(true)
  })
  .strict();

export const startupToggleArgsSchema = z
  .object({
    name: z.string().min(1).max(120),
    origin: z.enum(['hkcu-run', 'hklm-run', 'startup-folder', 'scheduled-task']),
    enabled: z.boolean(),
    confirmed: z.literal(true)
  })
  .strict();

export const appRemoveAppxArgsSchema = z
  .object({
    name: z.string().min(1).max(160),
    packageFullName: z.string().min(5).max(200).regex(/^[A-Za-z0-9._\-+~]+$/),
    confirmed: z.literal(true)
  })
  .strict();

export const appResolveIconArgsSchema = z
  .object({
    id: z.string().min(3).max(320)
  })
  .strict();

export const debloatBatchStartArgsSchema = z
  .object({
    targets: z
      .array(
        z
          .object({
            name: z.string().min(1).max(160),
            packageFullName: z.string().min(5).max(200).regex(/^[A-Za-z0-9._\-+~]+$/),
            displayName: z.string().min(1).max(200)
          })
          .strict()
      )
      .min(1)
      .max(50),
    confirmed: z.literal(true)
  })
  .strict();

export const debloatRemoveElevatedArgsSchema = z
  .object({
    scope: z.enum(['appx-provisioned', 'optional-feature', 'capability']),
    name: z.string().min(1).max(200),
    targetId: z.string().min(2).max(220).regex(/^[A-Za-z0-9._\-+~]+$/),
    confirmed: z.literal(true)
  })
  .strict();

const cleanupCategorySchema = z.enum(['user-temp', 'windows-temp', 'wer-reports', 'thumb-cache']);

export const cleanupPreparePlanArgsSchema = z
  .object({
    scanId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/).optional(),
    categories: z.array(cleanupCategorySchema).min(1).max(10)
  })
  .strict();

export const cleanupExecuteArgsSchema = z.union([
  z
    .object({
      planId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/),
      confirmed: z.literal(true)
    })
    .strict(),
  z
    .object({
      categories: z.array(cleanupCategorySchema).min(1).max(10),
      confirmed: z.literal(true)
    })
    .strict()
]);

export const deepCleanScanStartArgsSchema = z
  .object({
    mode: z.enum(['quick', 'deep', 'custom']).default('quick'),
    ruleIds: z.array(z.string().min(2).max(120)).max(200).optional(),
    volumeIds: z.array(z.string().min(2).max(120).regex(/^[A-Za-z0-9_:-]+$/)).max(32).optional()
  })
  .strict()
  .optional();

export const deepCleanSessionIdArgsSchema = z
  .object({
    sessionId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/)
  })
  .strict();

const deepCleanCategorySchema = z.enum([
  'windows-temp',
  'windows-diagnostics',
  'windows-caches',
  'windows-update',
  'browsers',
  'gpu-shaders',
  'games',
  'apps-dev',
  'external-catalog'
]);

export const deepCleanScanPageArgsSchema = z
  .object({
    sessionId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/),
    category: deepCleanCategorySchema.optional(),
    categories: z.array(deepCleanCategorySchema).max(20).optional(),
    ruleId: z.string().min(2).max(120).optional(),
    risk: z.enum(['safe', 'moderate', 'advanced', 'protected']).optional(),
    search: z.string().max(120).optional(),
    sortBy: z.enum(['name', 'size', 'mtime', 'type']).optional(),
    sortDirection: z.enum(['asc', 'desc']).optional(),
    offset: z.number().int().min(0).max(500000).optional(),
    limit: z.number().int().min(1).max(200).optional()
  })
  .strict();

export const deepCleanEligibleIdsArgsSchema = z
  .object({
    sessionId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/),
    categories: z.array(deepCleanCategorySchema).max(20).optional()
  })
  .strict();

export const deepCleanSelectionSummaryArgsSchema = z
  .object({
    sessionId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/),
    candidateIds: z.array(z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/)).max(100000),
    visibleCategories: z.array(deepCleanCategorySchema).max(20).optional(),
    visibleRisk: z.enum(['safe', 'moderate', 'advanced', 'protected']).optional(),
    visibleSearch: z.string().max(120).optional()
  })
  .strict();

export const deepCleanPlanCreateArgsSchema = z
  .object({
    sessionId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/),
    candidateIds: z.array(z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/)).min(1).max(100000)
  })
  .strict();

export const deepCleanPlanExecuteArgsSchema = z
  .object({
    planId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/),
    useQuarantine: z.boolean(),
    confirmedIrreversible: z.boolean().default(false),
    confirmedElevatedRisk: z.boolean().optional(),
    confirmedPlanDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    confirmed: z.literal(true)
  })
  .strict();

export const deepCleanPlanIdArgsSchema = z
  .object({
    planId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/)
  })
  .strict();

export const deepCleanQuarantineListArgsSchema = z
  .object({
    page: z.number().int().min(1).max(10000).optional(),
    pageSize: z.number().int().min(1).max(200).optional()
  })
  .strict()
  .optional();

export const deepCleanQuarantineRestoreArgsSchema = z
  .object({
    id: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/),
    overwrite: z.boolean().default(false)
  })
  .strict();

export const deepCleanQuarantinePurgeArgsSchema = z
  .object({
    id: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/),
    confirmed: z.literal(true)
  })
  .strict();

export const deepCleanQuarantinePurgeAllArgsSchema = z
  .object({
    confirmed: z.literal(true)
  })
  .strict();

export const deepCleanWindowsOfficialRunArgsSchema = z
  .object({
    actionId: z.enum(['dism-component-cleanup', 'recycle-bin-empty']),
    confirmedIrreversible: z.literal(true),
    confirmed: z.literal(true)
  })
  .strict();

export const deepCleanExternalToggleArgsSchema = z
  .object({
    enabled: z.boolean()
  })
  .strict();

export const storageAnalysisStartArgsSchema = z
  .object({
    rootPath: z.string().min(3).max(400).regex(/^[A-Za-z]:\\/),
    olderThanDays: z.number().int().min(0).max(3650).optional(),
    maxDepth: z.number().int().min(1).max(32).optional(),
    includeDuplicates: z.boolean().default(true)
  })
  .strict();

export const storageAnalysisIdArgsSchema = z
  .object({
    analysisId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/)
  })
  .strict();

const uuidSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/, 'GUID inválido');

export const gamingSetPowerPlanArgsSchema = z
  .object({
    guid: uuidSchema,
    confirmed: z.literal(true)
  })
  .strict();

export const gamingSaveProfileArgsSchema = z
  .object({
    gameId: z.string().min(2).max(160),
    gameName: z.string().min(1).max(160),
    platform: z.enum(['steam', 'epic', 'xbox', 'gog', 'ea', 'ubisoft', 'battlenet']),
    executablePath: z.string().max(512).nullable().optional(),
    gpuPreference: z.enum(['default', 'power-saving', 'high-performance']),
    preferredPowerPlanGuid: uuidSchema.nullable().optional(),
    notes: z.string().max(500).nullable().optional()
  })
  .strict();

export const gamingDeleteProfileArgsSchema = z
  .object({
    gameId: z.string().min(2).max(160),
    restoreGpuPreference: z.boolean().optional()
  })
  .strict();

export const networkPingArgsSchema = z
  .object({
    target: z.string().min(1).max(253).regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/, 'Destino inválido'),
    count: z.number().int().min(1).max(10).default(4)
  })
  .strict();

export const networkExportArgsSchema = z
  .object({
    redactSensitive: z.boolean().default(true)
  })
  .strict()
  .optional();

export const toolsOpenUriArgsSchema = z
  .object({
    uri: z.enum(ALLOWED_TOOL_URIS)
  })
  .strict();

export const toolsIntegrityCheckArgsSchema = z
  .object({
    kind: z.enum(['sfc-verify', 'dism-check', 'dism-scan'])
  })
  .strict();

export const toolsRestartExplorerArgsSchema = z
  .object({
    confirmed: z.literal(true)
  })
  .strict();

export const benchmarksRunArgsSchema = z
  .object({
    kind: z.enum(['cpu', 'memory', 'storage', 'all']),
    label: z.string().max(120).optional()
  })
  .strict();

export const benchmarksDeleteArgsSchema = z
  .object({
    id: z.string().min(4).max(96)
  })
  .strict();

export const essentialAppIdSchema = z.enum([
  'steam',
  'discord',
  'lightshot',
  '7zip',
  'cpuz',
  'hydra',
  'radmin-vpn',
  'vscode',
  'git',
  'riot-games',
  'java',
  'chatgpt',
  'claude',
  'opera-gx',
  'spotify',
  'adobe-reader'
]);

export const essentialsStartArgsSchema = z
  .object({
    ids: z.array(essentialAppIdSchema).min(1).max(16),
    confirmed: z.literal(true)
  })
  .strict();

export const gpuDriversStatusArgsSchema = z
  .object({
    forceRefresh: z.boolean().optional()
  })
  .strict()
  .optional();

export const gpuDriversStartOfferArgsSchema = z
  .object({
    gpuId: z.string().min(2).max(96).regex(/^[A-Za-z0-9_.:-]+$/),
    offerId: z.string().min(2).max(128).regex(/^[A-Za-z0-9_.:-]+$/),
    confirmed: z.literal(true)
  })
  .strict();

export const appUpdatesStartArgsSchema = z
  .object({
    offerTokens: z
      .array(z.string().min(6).max(64).regex(/^upg-[a-zA-Z0-9-]+$/))
      .min(1)
      .max(100),
    confirmed: z.literal(true)
  })
  .strict();

export const maintenanceOpIdSchema = z.enum([
  'dism-restore',
  'sfc-scan',
  'chkdsk-scan',
  'chkdsk-fix',
  'flush-dns',
  'clean-temp'
]);

export const maintenancePrepareTempPlanArgsSchema = z
  .object({
    scanId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/).optional(),
    tempScopes: z.array(z.enum(['user-temp', 'windows-temp'])).min(1).max(2)
  })
  .strict();

export const maintenanceStartArgsSchema = z
  .object({
    operations: z.array(maintenanceOpIdSchema).min(1).max(6),
    createRestorePoint: z.boolean(),
    tempScopes: z.array(z.enum(['user-temp', 'windows-temp'])).max(2),
    tempPlanId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/).optional(),
    expectedSystemVolumeId: z.string().min(4).max(160).regex(/^[A-Za-z0-9\\?{}_-]+$/).optional(),
    confirmed: z.literal(true),
    confirmTempCleanup: z.boolean().optional(),
    confirmChkdskFix: z.boolean().optional(),
    continueIfRestorePointFails: z.boolean().optional()
  })
  .strict();

export const maintenanceHistoryArgsSchema = z
  .object({
    limit: z.number().int().min(1).max(200).optional()
  })
  .strict()
  .optional();

const driverIdSchema = z.string().min(2).max(128).regex(/^[A-Za-z0-9_.:-]+$/);

export const driversCenterScanArgsSchema = z
  .object({
    queryOnlineSources: z.boolean().optional(),
    forceRefresh: z.boolean().optional()
  })
  .strict()
  .optional();

export const driversCenterStartArgsSchema = z
  .object({
    selections: z
      .array(
        z
          .object({
            deviceId: driverIdSchema,
            offerId: driverIdSchema
          })
          .strict()
      )
      .min(1)
      .max(30),
    createRestorePoint: z.boolean(),
    continueIfRestorePointFails: z.boolean().optional(),
    confirmed: z.literal(true)
  })
  .strict();

export const driversCenterConfirmModelArgsSchema = z
  .object({
    instanceId: z.string().min(4).max(300),
    modelId: driverIdSchema
  })
  .strict();

export const driversCenterConfirmBoardRevisionArgsSchema = z
  .object({
    revision: z.string().min(1).max(32).regex(/^[A-Za-z0-9._ -]+$/)
  })
  .strict();

export const driversCenterDeviceOfferArgsSchema = z
  .object({
    deviceId: driverIdSchema,
    offerId: driverIdSchema
  })
  .strict();

export const driversCenterBackupIdArgsSchema = z
  .object({
    backupId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/)
  })
  .strict();

export const driversCenterRemoveBackupArgsSchema = z
  .object({
    backupId: z.string().min(4).max(120).regex(/^[A-Za-z0-9_-]+$/),
    confirmed: z.literal(true),
    confirmOriginal: z.boolean().optional()
  })
  .strict();

export const debloatSnapshotIdArgsSchema = z
  .object({
    id: z.string().min(4).max(80).regex(/^debloat-snap-[A-Za-z0-9-]+$/)
  })
  .strict();

export const debloatSnapshotRestoreArgsSchema = z
  .object({
    snapshotId: z.string().min(4).max(80).regex(/^debloat-snap-[A-Za-z0-9-]+$/),
    itemId: z.string().min(3).max(260).optional(),
    confirmed: z.literal(true),
    acceptMsStoreTerms: z.boolean().optional()
  })
  .strict();

const duplicateFileGroupSchema = z.enum(['images', 'videos', 'audio', 'documents', 'archives']);

export const duplicatesStartArgsSchema = z
  .object({
    roots: z.array(z.string().min(2).max(500)).min(1).max(32),
    excludedDirs: z.array(z.string().min(2).max(500)).max(64).optional(),
    confirmSystemRoot: z.boolean().optional(),
    criteria: z
      .object({
        nameMode: z.enum(['off', 'exact', 'case-insensitive', 'ignore-copy-suffix']),
        ignoreExtension: z.boolean(),
        typeMode: z.enum(['off', 'same-extension']),
        useExtensionEquivalences: z.boolean(),
        dateSource: z.enum(['modified', 'created', 'exif-captured']),
        dateTolerance: z.enum(['ignore', 'exact', 'same-hour', 'same-day', 'within-hours', 'within-days']),
        dateToleranceValue: z.number().int().min(1).max(3650).optional(),
        sameSize: z.boolean(),
        sameContent: z.boolean()
      })
      .strict(),
    filters: z
      .object({
        fileGroups: z.array(duplicateFileGroupSchema).max(5).optional(),
        customExtensions: z.array(z.string().min(1).max(24)).max(50).optional(),
        minSizeBytes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
        maxSizeBytes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
        dateFromMs: z.number().finite().optional(),
        dateToMs: z.number().finite().optional(),
        includeHiddenOrSystem: z.boolean()
      })
      .strict()
  })
  .strict();

export const duplicatesSessionArgsSchema = z
  .object({
    sessionId: z.string().min(4).max(80).regex(/^dup-[A-Za-z0-9-]+$/).optional()
  })
  .strict()
  .optional();

export const duplicatesPageArgsSchema = z
  .object({
    sessionId: z.string().min(4).max(80).regex(/^dup-[A-Za-z0-9-]+$/),
    page: z.number().int().min(1).max(10000),
    pageSize: z.number().int().min(1).max(100),
    sortBy: z.enum(['reclaimable', 'count', 'name', 'date']).optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
    contentFilter: z.enum(['all', 'identical', 'different', 'partial']).optional(),
    extensionGroup: z.enum(['all', 'images', 'videos', 'audio', 'documents', 'archives', 'other']).optional(),
    folderFilter: z.string().max(300).optional(),
    search: z.string().max(200).optional()
  })
  .strict();

export const duplicatesThumbnailArgsSchema = z
  .object({
    sessionId: z.string().min(4).max(80).regex(/^dup-[A-Za-z0-9-]+$/),
    filePath: z.string().min(3).max(1024),
    size: z.number().int().min(32).max(384).optional()
  })
  .strict();

export const duplicatesFileActionArgsSchema = z
  .object({
    sessionId: z.string().min(4).max(80).regex(/^dup-[A-Za-z0-9-]+$/),
    filePath: z.string().min(3).max(1024)
  })
  .strict();

export const duplicatesRemovalPreviewArgsSchema = z
  .object({
    sessionId: z.string().min(4).max(80).regex(/^dup-[A-Za-z0-9-]+$/),
    fileIds: z.array(z.string().min(1).max(64)).min(1).max(100000)
  })
  .strict();

export const duplicatesRemoveArgsSchema = z
  .object({
    sessionId: z.string().min(4).max(80).regex(/^dup-[A-Za-z0-9-]+$/),
    fileIds: z.array(z.string().min(1).max(64)).min(1).max(100000),
    mode: z.enum(['quarantine', 'trash']),
    confirmed: z.literal(true),
    confirmDifferentContent: z.boolean().optional()
  })
  .strict();

export const duplicatesRemovalBatchIdArgsSchema = z
  .object({
    id: z.string().min(4).max(80).regex(/^dup-rem-[A-Za-z0-9-]+$/)
  })
  .strict();

export const duplicatesRemovalRestoreArgsSchema = z
  .object({
    batchId: z.string().min(4).max(80).regex(/^dup-rem-[A-Za-z0-9-]+$/),
    itemId: z.string().min(3).max(80),
    overwrite: z.boolean().optional(),
    confirmed: z.literal(true)
  })
  .strict();

export const duplicatesCheckFoldersArgsSchema = z
  .object({
    paths: z.array(z.string().min(1).max(1024)).max(64)
  })
  .strict();
