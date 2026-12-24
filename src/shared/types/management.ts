import type { DebloatRestorationClass, DebloatRestorationRecipe } from './debloat-backup';

export type {
  DebloatRestorationClass,
  DebloatRestorationRecipe,
  DebloatRestorationRecipeKind,
  DebloatSnapshotItem,
  DebloatSnapshotPayload,
  DebloatSnapshotRecord,
  DebloatSnapshotSummary,
  DebloatSnapshotTrigger
} from './debloat-backup';

/**
 * Tipos dos módulos da v0.3.0 — Gerenciamento do Windows:
 * Processos, Serviços, Inicialização, Aplicativos, Debloat e Limpeza assistida.
 */

// ---------------- Processos ----------------
export interface ProcessEntry {
  pid: number;
  name: string;
  executablePath: string | null;
  company: string | null;
  description: string | null;
  cpuSeconds: number | null;
  workingSetBytes: number;
  status: string;
  startTimeIso?: string | null;
  protected: boolean;
  protectedReason: string | null;
}

// ---------------- Serviços ----------------
export type ServiceStartMode = 'Auto' | 'AutoDelayed' | 'Manual' | 'Disabled' | 'Unknown';

export interface ServiceEntry {
  name: string;
  displayName: string;
  state: string;
  startMode: ServiceStartMode;
  pathName: string | null;
  description: string | null;
  dependencies: string[];
  protected: boolean;
  protectedReason: string | null;
  previousStartMode?: ServiceStartMode | null;
}

export type ServiceAction = 'start' | 'stop' | 'restart' | 'set-manual' | 'set-auto' | 'set-auto-delayed' | 'set-disabled';

// ---------------- Inicialização ----------------
export type StartupOrigin = 'hkcu-run' | 'hklm-run' | 'startup-folder' | 'scheduled-task';

export interface StartupEntry {
  id: string;
  name: string;
  command: string;
  origin: StartupOrigin;
  location: string;
  enabled: boolean;
  requiresAdmin: boolean;
  protected: boolean;
  protectedReason: string | null;
}

// ---------------- Aplicativos & Debloat ----------------
export type AppCategory = 'win32' | 'store-appx' | 'provisioned' | 'optional-feature' | 'system-essential';

export type AppPackageType = 'Appx/MSIX' | 'Win32';

export interface InstalledAppEntry {
  id: string;
  /** Identificador original e imutável do pacote/registro (usado para proteção e remoção). */
  name: string;
  /** Nome amigável de exibição resolvido via manifesto/Get-StartApps/DisplayName (com fallback explícito). */
  displayName: string;
  /** Publicador amigável para exibição (sem certificado X.500 bruto). */
  publisher: string | null;
  /** Certificado X.500 bruto (ex.: CN=...) quando disponível; exibido somente nos detalhes expansíveis. */
  publisherCertificate?: string | null;
  version: string | null;
  category: AppCategory;
  packageType?: AppPackageType;
  /** Nome do pacote no Windows ou chave de registro Win32. */
  systemIdentifier?: string;
  packageFullName: string | null;
  packageFamilyName?: string | null;
  installLocation?: string | null;
  /** Origem confirmada da instalação (não confundir com tipo do pacote nem oferta WinGet). */
  installOrigin?: string;
  installScope?: 'Usuário' | 'Sistema' | 'Não identificado';
  architecture?: string | null;
  signatureKind?: string | null;
  wingetId?: string | null;
  wingetSource?: string | null;
  hasIconCandidate?: boolean;
  displayNameFallbackUsed?: boolean;
  removable: boolean;
  protected: boolean;
  protectedReason: string | null;
  reinstallGuide: string | null;
  /** Classificação opcional enriquecida pelo catálogo de Debloat (Etapa 2A). */
  debloatCategory?: DebloatCategory;
  debloatRisk?: DebloatRisk;
  dependenciesNote?: string | null;
  alternativeAction?: string | null;
  requiresIndividualAction?: boolean;
  presetTags?: string[];
}

// ---------------- Inventário Ampliado de Debloat (Etapa 2A — Somente Leitura) ----------------
export type DebloatScope =
  | 'appx-user'
  | 'appx-provisioned'
  | 'win32'
  | 'optional-feature'
  | 'capability'
  | 'visibility-policy';

export type DebloatCategory =
  | 'apps-utilities'
  | 'games-media'
  | 'productivity-sync'
  | 'optional-features'
  | 'accessibility-tools'
  | 'system-protected'
  | 'other';

export type DebloatRisk = 'safe' | 'moderate' | 'high' | 'protected';

export type DebloatItemStatus =
  | 'present'
  | 'absent'
  | 'protected'
  | 'requires-admin'
  | 'deprecated';

export interface DebloatInventoryItem {
  /** ID estável combinando escopo + identificador técnico. */
  id: string;
  /** ID da entrada do catálogo quando houver correspondência conhecida. */
  catalogId: string | null;
  displayName: string;
  /** Identificador técnico exato no Windows (PackageName, PackageFullName, FeatureName ou CapabilityName). */
  systemIdentifier: string;
  packageFullName: string | null;
  packageFamilyName: string | null;
  scope: DebloatScope;
  category: DebloatCategory;
  status: DebloatItemStatus;
  risk: DebloatRisk;
  publisher: string | null;
  publisherCertificate: string | null;
  version: string | null;
  installOrigin: string;
  /** Somente true quando elegível à remoção segura do usuário atual na etapa atual. */
  removableNow: boolean;
  /** Somente true quando elevado (Admin) e aprovado na allowlist fechada da Etapa 3B (ação individual). */
  elevatedRemovable?: boolean;
  requiresAdmin: boolean;
  requiresIndividualAction: boolean;
  protected: boolean;
  protectedReason: string | null;
  dependenciesNote: string | null;
  alternativeAction: string | null;
  reinstallGuide: string | null;
  statusDetail: string | null;
  presetTags: string[];
  /** Referência ao appId do inventário para carregamento de ícone local quando disponível. */
  iconAppId: string | null;
  hasIconCandidate: boolean;
  /** Caminho de instalação do pacote Appx no disco, quando disponível. */
  installLocation?: string | null;
  /** Indica se o pacote Appx também está provisionado ou instalado para outro usuário. */
  isProvisionedOrOtherUser?: boolean;
  /** Para recursos opcionais, indica se o payload continua presente no disco. */
  payloadPresentOnDisk?: boolean | null;
  /** Classe de restauração calculada antes da remoção (Etapa 2, v2.1.0). */
  restorationClass: DebloatRestorationClass;
  /** Receita técnica de restauração associada ao item. */
  restorationRecipe: DebloatRestorationRecipe;
}

export interface DebloatInventoryReport {
  scannedAt: number;
  isAdmin: boolean;
  provisionedAccessible: boolean;
  optionalFeaturesAccessible: boolean;
  capabilitiesAccessible: boolean;
  accessNotes: string[];
  items: DebloatInventoryItem[];
  counts: {
    total: number;
    present: number;
    absent: number;
    protected: number;
    requiresAdmin: number;
    deprecated: number;
    byScope: Record<DebloatScope, number>;
  };
}

// ---------------- Fila de Remoção Seletiva Debloat (Etapa 2B — Usuário Atual) ----------------
export type DebloatBatchItemStatus =
  | 'queued'
  | 'removing'
  | 'removed'
  | 'blocked-protected'
  | 'failed'
  | 'not-started';

export interface DebloatBatchTarget {
  name: string;
  packageFullName: string;
  displayName: string;
}

export interface DebloatBatchItemState {
  name: string;
  packageFullName: string;
  displayName: string;
  status: DebloatBatchItemStatus;
  message: string | null;
  reinstallGuide: string | null;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface DebloatQueueState {
  runId: string | null;
  running: boolean;
  stopAfterCurrent: boolean;
  startedAt: number | null;
  finishedAt: number | null;
  items: DebloatBatchItemState[];
}

export type DebloatElevatedScope = 'appx-provisioned' | 'optional-feature' | 'capability';

export interface DebloatElevatedRemovalResult {
  removed: boolean;
  rebootRequired: boolean;
  reinstallGuide: string | null;
  message: string;
}

// ---------------- Limpeza Assistida ----------------
export type CleanupCategoryId = 'user-temp' | 'windows-temp' | 'wer-reports' | 'thumb-cache';

export interface CleanupFileSample {
  name: string;
  path: string;
  sizeBytes: number;
}

export interface CleanupCategoryScan {
  id: CleanupCategoryId;
  name: string;
  location: string;
  description: string;
  risk: string;
  fileCount: number;
  reclaimableBytes: number;
  sampleFiles: CleanupFileSample[];
  accessible: boolean;
  error: string | null;
}

export interface CleanupScanReport {
  /** Identificador imutável da prévia gerada pela varredura. */
  scanId: string;
  scannedAt: number;
  totalReclaimableBytes: number;
  totalFiles: number;
  categories: CleanupCategoryScan[];
}

export interface CleanupExecutionPlanPreview {
  planId: string;
  scanId: string;
  createdAt: number;
  categories: CleanupCategoryId[];
  fileCount: number;
  directoryCount: number;
  totalBytes: number;
  sampleFiles: CleanupFileSample[];
  requiresConfirmation: true;
}

export interface CleanupExecuteReport {
  planId: string;
  executedAt: number;
  deletedFiles: number;
  deletedDirectories?: number;
  skippedFiles: number;
  reclaimedBytes: number;
  errors: string[];
  /** True quando a chamada recebeu apenas categorias sem plano confirmado; nada foi excluído. */
  confirmationRequired?: boolean;
  pendingPlan?: CleanupExecutionPlanPreview;
}
