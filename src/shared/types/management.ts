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
  protected: boolean;
  protectedReason: string | null;
}

// ---------------- Serviços ----------------
export type ServiceStartMode = 'Auto' | 'Manual' | 'Disabled' | 'Unknown';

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
}

export type ServiceAction = 'start' | 'stop' | 'restart' | 'set-manual' | 'set-auto' | 'set-disabled';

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

export interface InstalledAppEntry {
  id: string;
  name: string;
  displayName: string;
  publisher: string | null;
  version: string | null;
  category: AppCategory;
  packageFullName: string | null;
  removable: boolean;
  protected: boolean;
  protectedReason: string | null;
  reinstallGuide: string | null;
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
  scannedAt: number;
  totalReclaimableBytes: number;
  totalFiles: number;
  categories: CleanupCategoryScan[];
}

export interface CleanupExecuteReport {
  executedAt: number;
  deletedFiles: number;
  skippedFiles: number;
  reclaimedBytes: number;
  errors: string[];
}
