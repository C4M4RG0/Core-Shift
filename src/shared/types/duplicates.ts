export type DuplicateNameMode = 'off' | 'exact' | 'case-insensitive' | 'ignore-copy-suffix';

export type DuplicateTypeMode = 'off' | 'same-extension';

export type DuplicateFileGroup = 'images' | 'videos' | 'audio' | 'documents' | 'archives';

export type DuplicateDateSource = 'modified' | 'created' | 'exif-captured';

export type DuplicateDateTolerance =
  | 'ignore'
  | 'exact'
  | 'same-hour'
  | 'same-day'
  | 'within-hours'
  | 'within-days';

export type DuplicateContentMatch = 'identical' | 'different' | 'partial' | 'pending';

export type DuplicateSortBy = 'reclaimable' | 'count' | 'name' | 'date';

export type DuplicateSortDir = 'asc' | 'desc';

export type DuplicateScanPhase =
  | 'enumerating'
  | 'grouping'
  | 'hashing'
  | 'completed'
  | 'cancelled'
  | 'error';

export interface DuplicateCriteria {
  nameMode: DuplicateNameMode;
  ignoreExtension: boolean;
  typeMode: DuplicateTypeMode;
  useExtensionEquivalences: boolean;
  dateSource: DuplicateDateSource;
  dateTolerance: DuplicateDateTolerance;
  /** Usado em `within-hours` (horas) ou `within-days` (dias). */
  dateToleranceValue?: number;
  sameSize: boolean;
  sameContent: boolean;
}

export interface DuplicateScanFilters {
  fileGroups?: DuplicateFileGroup[];
  customExtensions?: string[];
  minSizeBytes?: number;
  maxSizeBytes?: number;
  dateFromMs?: number;
  dateToMs?: number;
  includeHiddenOrSystem: boolean;
}

export interface DuplicateScanConfig {
  roots: string[];
  excludedDirs?: string[];
  confirmSystemRoot?: boolean;
  criteria: DuplicateCriteria;
  filters: DuplicateScanFilters;
}

export interface DuplicateFileEntry {
  id: string;
  path: string;
  name: string;
  dir: string;
  extension: string;
  sizeBytes: number;
  mtimeMs: number;
  ctimeMs: number;
  capturedAtMs: number | null;
  captureDateUnavailable: boolean;
  comparedDateMs: number;
  cameraMake: string | null;
  cameraModel: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  sha256: string | null;
}

export interface DuplicateContentSubgroup {
  sha256: string;
  fileIds: string[];
  sizeBytes: number;
}

export interface DuplicateGroup {
  id: string;
  matchSummary: string;
  contentMatch: DuplicateContentMatch;
  /** Nunca true para grupos com `contentMatch === 'different'`. */
  autoSelectable: boolean;
  reclaimableBytes: number;
  totalBytes: number;
  fileCount: number;
  primaryName: string;
  latestDateMs: number;
  extensionGroup: DuplicateFileGroup | 'other';
  files: DuplicateFileEntry[];
  contentSubgroups: DuplicateContentSubgroup[];
}

export interface DuplicateScanProgress {
  sessionId: string;
  phase: DuplicateScanPhase;
  startedAt: number;
  finishedAt: number | null;
  scannedFiles: number;
  matchedFiles: number;
  hashedFiles: number;
  totalGroups: number;
  totalReclaimableBytes: number;
  skippedHardLinks: number;
  skippedReparsePoints: number;
  skippedCloudOnly?: number;
  inaccessibleCount: number;
  memoryLimitHit: boolean;
  error: string | null;
}

export interface DuplicatePageRequest {
  sessionId: string;
  page: number;
  pageSize: number;
  sortBy?: DuplicateSortBy;
  sortDir?: DuplicateSortDir;
  contentFilter?: 'all' | 'identical' | 'different' | 'partial';
  extensionGroup?: 'all' | DuplicateFileGroup | 'other';
  folderFilter?: string;
  search?: string;
}

export interface DuplicatePageResult {
  sessionId: string;
  page: number;
  pageSize: number;
  totalGroups: number;
  totalFilteredGroups: number;
  totalPages: number;
  groups: DuplicateGroup[];
}

export type DuplicateRemovalMode = 'quarantine' | 'trash';

export interface DuplicateRemovalItemRecord {
  id: string;
  groupId: string;
  originalPath: string;
  fileName: string;
  sizeBytes: number;
  sha256: string | null;
  mode: DuplicateRemovalMode;
  quarantineId: string | null;
  restoredAt: number | null;
  quarantineStatus?: 'quarantined' | 'restored' | 'purged' | null;
}

export interface DuplicateRemovalBatchPayload {
  schemaVersion: 1;
  createdAt: number;
  label: string;
  mode: DuplicateRemovalMode;
  freedBytes: number;
  items: DuplicateRemovalItemRecord[];
}

export interface DuplicateRemovalBatchSummary {
  id: string;
  createdAt: number;
  label: string;
  mode: DuplicateRemovalMode;
  itemCount: number;
  restoredCount: number;
  freedBytes: number;
  sha256: string;
  integrityOk: boolean;
}

export interface DuplicateRemovalBatchRecord extends DuplicateRemovalBatchSummary {
  payload: DuplicateRemovalBatchPayload;
}

export interface DuplicateRemovalPreviewGroup {
  id: string;
  primaryName: string;
  contentMatch: DuplicateContentMatch;
  removingCount: number;
  remainingCount: number;
  totalCount: number;
}

export interface DuplicateRemovalUnmatchedFile {
  id: string;
  name: string;
  path: string;
  groupId: string;
  groupPrimaryName: string;
  contentMatch: DuplicateContentMatch;
}

export interface DuplicateRemovalPreview {
  totalSelectedFiles: number;
  totalGroups: number;
  totalBytes: number;
  skippedGuardCount: number;
  affectedGroups: DuplicateRemovalPreviewGroup[];
  filesWithoutIdenticalKeptCopy: DuplicateRemovalUnmatchedFile[];
  requiresContentConfirmation: boolean;
}

export interface DuplicateRemovalExecutionResult {
  batchId: string | null;
  mode: DuplicateRemovalMode;
  movedCount: number;
  freedBytes: number;
  skippedChanged: Array<{ path: string; reason: string }>;
  skippedGuardCount: number;
  errors: Array<{ path: string; error: string }>;
}

export interface DuplicateRestoreItemResult {
  restored: boolean;
  conflict: boolean;
  message: string;
  restoredPath: string | null;
}
