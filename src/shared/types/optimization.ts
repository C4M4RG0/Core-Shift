/**
 * Modelo de dados do motor de otimização.
 * As definições são declarativas: cada alteração (ChangeSpec) sabe como ser
 * detectada, aplicada, verificada e revertida pelo adaptador correspondente.
 */

export type RiskLevel = 'safe' | 'moderate' | 'advanced' | 'experimental';
export type RestartRequirement = 'none' | 'explorer' | 'logoff' | 'reboot';
export type OptimizationCategory =
  | 'visual'
  | 'privacy'
  | 'suggestions'
  | 'gaming'
  | 'search'
  | 'background'
  | 'power'
  | 'network'
  | 'system';

export type RegistryHive = 'HKCU' | 'HKLM';
export type RegistryValueType = 'REG_DWORD' | 'REG_SZ' | 'REG_QWORD' | 'REG_EXPAND_SZ' | 'REG_MULTI_SZ' | 'REG_BINARY';
export type RegistryData = number | string;

export interface RegistryChangeSpec {
  kind: 'registry';
  hive: RegistryHive;
  key: string;
  /** Nome do valor no Registro; string vazia `""` representa o valor padrão `(Default)` (`/ve`). */
  name: string;
  valueType: 'REG_DWORD' | 'REG_SZ';
  target: RegistryData;
  /** Valor padrão do Windows quando a chave não existe (documentação). */
  windowsDefault?: RegistryData | null;
  /** Quando true e o valor não existia antes, a reversão remove a subchave inteira (ex.: CLSID InprocServer32). */
  deleteKeyOnRevert?: boolean;
}

export type ChangeSpec = RegistryChangeSpec;

export interface EvidenceRef {
  title: string;
  url?: string;
  note?: string;
}

export interface CompatibilityRule {
  /** Sistemas suportados. */
  os: Array<'win10' | 'win11'>;
  minBuild?: number;
  maxBuild?: number;
  /** EditionIDs nos quais a otimização não deve ser oferecida. */
  excludedEditions?: string[];
  /** Restringe a determinados tipos de chassi. */
  chassis?: Array<'desktop' | 'notebook'>;
  /** Exige ao menos uma GPU destes fabricantes. */
  gpuVendors?: Array<'NVIDIA' | 'AMD' | 'Intel'>;
}

export interface OptimizationDefinition {
  id: string;
  name: string;
  description: string;
  category: OptimizationCategory;
  purpose: string;
  benefits: string[];
  sideEffects: string[];
  evidence: EvidenceRef[];
  compatibility: CompatibilityRule;
  hardwareNotes?: string;
  risk: RiskLevel;
  requiresAdmin: boolean;
  restart: RestartRequirement;
  dependencies: string[];
  conflicts: string[];
  reversible: boolean;
  reversibilityNote?: string;
  changes: ChangeSpec[];
  /** Permite marcar itens apenas informativos (somente detecção). */
  detectOnly?: boolean;
}

/** Valor observado de um registro. */
export interface RegistryReadResult {
  exists: boolean;
  type: RegistryValueType | null;
  value: RegistryData | null;
  keyExists?: boolean;
  error?: string;
}

export type OptimizationState =
  | 'applied'
  | 'not-applied'
  | 'partial'
  | 'unknown'
  | 'incompatible';

export interface CompatibilityIssue {
  code:
    | 'OS_NOT_SUPPORTED'
    | 'BUILD_TOO_OLD'
    | 'BUILD_TOO_NEW'
    | 'EDITION_EXCLUDED'
    | 'CHASSIS_NOT_SUPPORTED'
    | 'GPU_NOT_SUPPORTED'
    | 'UNKNOWN_SYSTEM';
  detail?: string;
}

export interface ChangeObservation {
  change: ChangeSpec;
  current: RegistryReadResult;
  matchesTarget: boolean;
}

export interface DetectionResult {
  id: string;
  state: OptimizationState;
  observations: ChangeObservation[];
  compatibility: CompatibilityIssue[];
  detectedAt: number;
  error?: string;
}

export type PlannedAction = 'set' | 'none';

export interface PlannedChange {
  change: ChangeSpec;
  current: RegistryReadResult;
  action: PlannedAction;
  /** Descrição de como esta alteração será revertida. */
  revertStrategy: 'restore-value' | 'delete-value' | 'nothing';
}

export type PlanBlockReason =
  | 'INCOMPATIBLE'
  | 'ALREADY_APPLIED'
  | 'CONFLICT'
  | 'MISSING_DEPENDENCY'
  | 'DETECTION_FAILED'
  | 'DETECT_ONLY'
  | 'REQUIRES_ADMIN'
  | 'UNKNOWN_ID';

export interface PlannedOptimization {
  id: string;
  name: string;
  risk: RiskLevel;
  requiresAdmin: boolean;
  restart: RestartRequirement;
  reversible: boolean;
  /** Estado atual lido do sistema na simulação (ou 'unknown' quando indisponível). */
  currentState?: OptimizationState;
  willApply: boolean;
  blockedBy: PlanBlockReason[];
  blockDetails: string[];
  changes: PlannedChange[];
}

export interface SimulationPlan {
  id: string;
  createdAt: number;
  items: PlannedOptimization[];
  summary: {
    total: number;
    willApply: number;
    skipped: number;
    requiresAdmin: boolean;
    restart: RestartRequirement;
    highestRisk: RiskLevel;
    irreversible: string[];
  };
  /** Na versão 0.1.0 a aplicação real permanece bloqueada. */
  applyAvailable: boolean;
  applyUnavailableReason?: string;
}

/** Descritor serializável enviado ao renderer. */
export type OptimizationDescriptor = OptimizationDefinition;

export interface SystemContext {
  build: number | null;
  isWindows11: boolean;
  editionId: string | null;
  chassis: 'desktop' | 'notebook' | 'outro' | 'desconhecido';
  gpuVendors: string[];
  userIsAdmin: boolean;
}

export const RISK_ORDER: Record<RiskLevel, number> = {
  safe: 0,
  moderate: 1,
  advanced: 2,
  experimental: 3
};

export const RESTART_ORDER: Record<RestartRequirement, number> = {
  none: 0,
  explorer: 1,
  logoff: 2,
  reboot: 3
};
