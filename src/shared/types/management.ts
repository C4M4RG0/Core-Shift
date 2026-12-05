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
