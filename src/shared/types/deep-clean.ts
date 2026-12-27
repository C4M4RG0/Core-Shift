/**
 * Contratos de dados do módulo Deep Clean (Etapa 2 — motor de varredura real em leitura).
 */

export type DeepCleanRisk = 'safe' | 'moderate' | 'advanced' | 'protected';

export type DeepCleanCategoryId =
  | 'windows-temp'
  | 'windows-diagnostics'
  | 'windows-caches'
  | 'windows-update'
  | 'browsers'
  | 'gpu-shaders'
  | 'games'
  | 'apps-dev'
  | 'external-catalog';

export type DeepCleanRecoveryMode =
  | 'quarantine-supported'
  | 'auto-regenerated-cache'
  | 'irreversible-confirm-required';

export type DeepCleanScanMode = 'quick' | 'deep' | 'custom';

export type DeepCleanSortField = 'name' | 'size' | 'mtime' | 'type';

export type DeepCleanSortDirection = 'asc' | 'desc';

export interface DeepCleanVolumeInfo {
  /** Identidade estável do volume (independente da letra). */
  volumeId: string;
  /** Letra da unidade normalizada (ex.: 'C:'). */
  letter: string;
  label: string | null;
  fileSystem: string | null;
  totalBytes: number | null;
  freeBytes: number | null;
  driveType: 'fixed' | 'removable' | 'other';
  busType?: string | null;
  isExternal?: boolean;
  isSystemVolume: boolean;
  accessible: boolean;
  statusNote: string | null;
}

export type DeepCleanSessionStatus = 'running' | 'completed' | 'partial' | 'cancelled' | 'failed';

export interface DeepCleanRule {
  id: string;
  name: string;
  description: string;
  category: DeepCleanCategoryId;
  origin: 'coreshift-native' | 'external-winapp2';
  license: string;
  version: string;
  validationState: 'verified' | 'experimental';
  detectConditions: string[];
  compatibility: {
    os: Array<'win10' | 'win11'>;
    minBuild?: number;
  };
  allowedRoots: string[];
  includePatterns: string[];
  excludePatterns: string[];
  minAgeHours?: number;
  requiresAdmin: boolean;
  risk: DeepCleanRisk;
  sideEffects: string;
  recoveryMode: DeepCleanRecoveryMode;
  recoveryNote: string;
  maxDepth?: number;
}

export interface DeepCleanCandidate {
  candidateId: string;
  ruleId: string;
  matchedRuleIds: string[];
  category: DeepCleanCategoryId;
  risk: DeepCleanRisk;
  relativePath: string;
  fullPath: string;
  fileName: string;
  logicalBytes: number;
  estimatedReclaimableBytes: number;
  allocatedBytes: number | null;
  isHardLinkDuplicate: boolean;
  mtimeMs: number;
  reason: string;
  recoveryMode: DeepCleanRecoveryMode;
  volumeId?: string;
  volumeLetter?: string;
}

export interface DeepCleanCategorySummary {
  category: DeepCleanCategoryId;
  candidateCount: number;
  logicalBytes: number;
  estimatedReclaimableBytes: number;
  inaccessibleCount: number;
  reparseSkippedCount: number;
  ruleIds: string[];
}

export interface DeepCleanScanSession {
  sessionId: string;
  catalogVersion: string;
  mode: DeepCleanScanMode;
  status: DeepCleanSessionStatus;
  startedAt: number;
  finishedAt: number | null;
  durationMs: number;
  currentCategory: DeepCleanCategoryId | null;
  currentRuleId: string | null;
  scannedFiles: number;
  matchedCandidates: number;
  inaccessibleCount: number;
  reparseSkippedCount: number;
  hardLinkDedupedCount: number;
  overlapDedupedCount: number;
  totalLogicalBytes: number;
  totalEstimatedReclaimableBytes: number;
  warnings: string[];
  categories: DeepCleanCategorySummary[];
  /** Identidades estáveis dos volumes efetivamente selecionados para esta varredura. */
  selectedVolumeIds?: string[];
  /** Letras dos volumes selecionados (para exibição e comparação). */
  selectedVolumeLetters?: string[];
  /** Quantidade de regras ignoradas porque suas raízes pertencem a outros volumes (ex.: volume do sistema). */
  rulesOutsideSelectedVolumes?: number;
}

export interface DeepCleanScanPageRequest {
  sessionId: string;
  category?: DeepCleanCategoryId;
  /** Filtro de múltiplas categorias (vazio/omitido = Todas). */
  categories?: DeepCleanCategoryId[];
  ruleId?: string;
  risk?: DeepCleanRisk;
  search?: string;
  sortBy?: DeepCleanSortField;
  sortDirection?: DeepCleanSortDirection;
  offset?: number;
  limit?: number;
}

export interface DeepCleanEligibleIdsRequest {
  sessionId: string;
  /** Quando informado, limita a seleção em massa segura às categorias indicadas. */
  categories?: DeepCleanCategoryId[];
}

export interface DeepCleanEligibleIdsResult {
  sessionId: string;
  candidateIds: string[];
  totalCount: number;
  totalEstimatedReclaimableBytes: number;
}

export interface DeepCleanSelectionSummaryRequest {
  sessionId: string;
  candidateIds: string[];
  visibleCategories?: DeepCleanCategoryId[];
  visibleRisk?: DeepCleanRisk;
  visibleSearch?: string;
}

export interface DeepCleanSelectionSummary {
  sessionId: string;
  selectedCount: number;
  selectedEstimatedReclaimableBytes: number;
  selectedLogicalBytes: number;
  visibleSelectedCount: number;
  hiddenSelectedCount: number;
  byRisk: {
    safe: number;
    moderate: number;
    advanced: number;
  };
}

export interface DeepCleanScanPageResult {
  sessionId: string;
  total: number;
  offset: number;
  limit: number;
  items: DeepCleanCandidate[];
}

export interface DeepCleanExportResult {
  saved: boolean;
  path: string | null;
  candidateCount: number;
}

// ---------------- Etapa 3 — Plano Imutável, Execução e Quarentena ----------------
export interface DeepCleanPlanItem {
  candidateId: string;
  ruleId: string;
  category: DeepCleanCategoryId;
  risk: DeepCleanRisk;
  fileName: string;
  relativePath: string;
  logicalBytes: number;
  estimatedReclaimableBytes: number;
  recoveryMode: DeepCleanRecoveryMode;
}

export interface DeepCleanPlanRiskRuleDetail {
  ruleId: string;
  ruleName: string;
  sideEffects: string;
  recoveryMode: DeepCleanRecoveryMode;
  recoveryNote: string;
  itemCount: number;
}

export interface DeepCleanPlanRiskGroup {
  risk: 'safe' | 'moderate' | 'advanced';
  itemCount: number;
  totalLogicalBytes: number;
  totalEstimatedReclaimableBytes: number;
  rules: DeepCleanPlanRiskRuleDetail[];
  items: DeepCleanPlanItem[];
}

export interface DeepCleanExecutionPlan {
  planId: string;
  sessionId: string;
  /** Hash SHA-256 canônico vinculando a confirmação ao identificador e conteúdo exato do plano. */
  planDigest: string;
  createdAt: number;
  itemCount: number;
  totalLogicalBytes: number;
  totalEstimatedReclaimableBytes: number;
  hasIrreversibleItems: boolean;
  /** True quando o plano inclui ao menos um item de risco Moderado ou Avançado. */
  requiresElevatedRiskConfirmation: boolean;
  quarantineEligibleCount: number;
  riskGroups: DeepCleanPlanRiskGroup[];
  items: DeepCleanPlanItem[];
}

export type DeepCleanExecutionItemStatus =
  | 'queued'
  | 'processing'
  | 'deleted'
  | 'quarantined'
  | 'skipped-changed'
  | 'skipped-reparse'
  | 'skipped-in-use'
  | 'skipped-not-found'
  | 'failed'
  | 'not-started';

export interface DeepCleanExecutionItemResult {
  candidateId: string;
  ruleId: string;
  fileName: string;
  relativePath: string;
  status: DeepCleanExecutionItemStatus;
  reclaimedBytes: number;
  quarantinedBytes: number;
  quarantineId: string | null;
  message: string | null;
}

export interface DeepCleanExecutionReport {
  planId: string;
  sessionId: string;
  running: boolean;
  stopAfterCurrent: boolean;
  useQuarantine: boolean;
  startedAt: number;
  finishedAt: number | null;
  counts: {
    total: number;
    deleted: number;
    quarantined: number;
    skipped: number;
    failed: number;
    notStarted: number;
  };
  reclaimedBytes: number;
  quarantinedBytes: number;
  items: DeepCleanExecutionItemResult[];
}

export interface DeepCleanQuarantineItem {
  id: string;
  planId: string;
  ruleId: string;
  originalPath: string;
  quarantinePath: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  createdAt: number;
  expiresAt: number;
  restoredAt: number | null;
  purgedAt: number | null;
}

export interface DeepCleanQuarantineSummary {
  activeCount: number;
  occupiedBytes: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  items: DeepCleanQuarantineItem[];
}

export interface DeepCleanPurgeAllResult {
  purgedCount: number;
  freedBytes: number;
  failedCount: number;
  /** Itens que continuam na quarentena, com o motivo em texto claro e sem caminhos. */
  failures: Array<{ id: string; fileName: string; reason: string }>;
}

export interface UnregisteredQuarantineFile {
  path: string;
  fileName: string;
  sizeBytes: number;
  modifiedAt: number;
  reason: string;
}

export interface DeepCleanRestoreResult {
  restored: boolean;
  conflict: boolean;
  message: string;
  restoredPath: string | null;
}

// ---------------- Rodada 4.1 — Ações Oficiais do Windows ----------------
export type WindowsOfficialActionId = 'dism-component-cleanup' | 'recycle-bin-empty';

export interface WindowsOfficialDiagnostics {
  checkedAt: number;
  windowsOldPresent: boolean;
  windowsOldPath: string;
  windowsOldRollbackWarning: string;
  compactOsNote: string;
  actions: Array<{
    id: WindowsOfficialActionId;
    title: string;
    description: string;
    mechanism: string;
    requiresAdmin: boolean;
    irreversible: boolean;
    sideEffectWarning: string;
  }>;
}

export interface WindowsOfficialActionResult {
  actionId: WindowsOfficialActionId;
  ok: boolean;
  requiresAdmin: boolean;
  rebootRequired: boolean;
  summary: string;
  output: string;
  executedAt: number;
}

// ---------------- Rodada 4.5 — Catálogo Externo Declarativo (Winapp2 opcional) ----------------
export interface ExternalCatalogStatus {
  installed: boolean;
  enabled: boolean;
  sourceLabel: string | null;
  sha256: string | null;
  license: string | null;
  importedAt: number | null;
  acceptedCount: number;
  rejectedCount: number;
  sampleRejected: Array<{ section: string; reason: string }>;
}

// ---------------- Etapa 5 — Análise de Armazenamento (Somente Leitura) ----------------
export type StorageAnalysisStatus = 'running' | 'completed' | 'partial' | 'cancelled' | 'failed';

export type StorageFileCategory =
  | 'videos'
  | 'images'
  | 'audio'
  | 'documents'
  | 'archives-installers'
  | 'temp-logs'
  | 'code-data'
  | 'other';

export interface StorageAnalyzedFile {
  path: string;
  relativePath: string;
  name: string;
  extension: string;
  category: StorageFileCategory;
  sizeBytes: number;
  mtimeMs: number;
}

export interface StorageDuplicateGroup {
  hash: string;
  sizeBytes: number;
  wastedBytes: number;
  files: StorageAnalyzedFile[];
}

export interface StorageDistributionEntry {
  key: string;
  fileCount: number;
  totalBytes: number;
}

export interface StorageDirSummary {
  path: string;
  relativePath: string;
  fileCount: number;
  totalBytes: number;
}

export interface StorageAnalysisReport {
  analysisId: string;
  rootPath: string;
  status: StorageAnalysisStatus;
  phase: 'enumerating' | 'hashing-duplicates' | 'done';
  startedAt: number;
  finishedAt: number | null;
  durationMs: number;
  scannedFiles: number;
  scannedDirs: number;
  totalBytes: number;
  inaccessibleCount: number;
  reparseSkippedCount: number;
  hardLinkIgnoredCount: number;
  largestFiles: StorageAnalyzedFile[];
  archivesAndInstallers: StorageAnalyzedFile[];
  emptyDirs: string[];
  duplicateGroups: StorageDuplicateGroup[];
  duplicateWastedBytes: number;
  heaviestDirs: StorageDirSummary[];
  byExtension: StorageDistributionEntry[];
  byCategory: StorageDistributionEntry[];
  warnings: string[];
}
