/**
 * Tipos compartilhados da área Drivers (Periféricos e Placa-mãe e componentes).
 */

export type SystemPlatformType = 'oem-laptop' | 'oem-desktop' | 'custom-desktop' | 'unknown';

export type BoardRevisionSource = 'detected' | 'user-confirmed' | 'unknown';

export interface ComputerPlatformIdentity {
  computerManufacturer: string | null;
  computerModel: string | null;
  boardManufacturer: string | null;
  boardProduct: string | null;
  boardRevision: string | null;
  boardRevisionSource?: BoardRevisionSource;
  boardRevisionOptions?: string[];
  chassis: string | null;
  platformType: SystemPlatformType;
  windowsCaption: string | null;
  windowsVersion: string | null;
  windowsBuild: number;
  windowsArch: 'x64' | 'arm64' | 'x86' | 'unknown';
  userIsAdmin: boolean;
}

export type DeviceBusType = 'USB' | 'PCI' | 'BTHENUM' | 'HID' | 'ACPI' | 'OTHER';

export interface PnpDeviceRaw {
  instanceId: string;
  name: string;
  deviceClass: string | null;
  manufacturer: string | null;
  hardwareIds: string[];
  compatibleIds: string[];
  driverVersion: string | null;
  driverProvider: string | null;
  driverInfName: string | null;
  driverDate: string | null;
  problemCode: number;
  busType: DeviceBusType;
  vid: string | null;
  pid: string | null;
  usbInterface: string | null;
  ven: string | null;
  dev: string | null;
  subsys: string | null;
  rev?: string | null;
  isComposite: boolean;
  isBluetooth: boolean;
  isInboxDriver?: boolean;
}

export interface CompanionAppPresence {
  appId: string;
  displayName: string;
  installed: boolean;
  version: string | null;
}

export interface PnpScanRawPayload {
  platform: ComputerPlatformIdentity;
  devices: PnpDeviceRaw[];
  companionApps: CompanionAppPresence[];
}

export type DriverAreaTab = 'peripherals' | 'motherboard';

export type PeripheralBrand = 'Logitech' | 'Razer' | 'AKKO' | 'AULA' | 'Attack Shark' | 'Redragon';

export type MotherboardComponentCategory =
  | 'ethernet'
  | 'wifi'
  | 'bluetooth'
  | 'chipset'
  | 'audio'
  | 'gpu-audio'
  | 'usb'
  | 'storage'
  | 'unknown';

export type DriverDeviceStatus =
  | 'awaiting-query'
  | 'update-available'
  | 'up-to-date'
  | 'no-update-found'
  | 'windows-native-driver'
  | 'gpu-audio-redirect'
  | 'incompatible-candidate'
  | 'source-unavailable'
  | 'missing-driver'
  | 'working-windows-hid'
  | 'model-unconfirmed'
  | 'inconclusive'
  | 'inventory-only';

export type DriverDiscoverySourceId =
  | 'oem-catalog'
  | 'windows-update-agent'
  | 'microsoft-update-catalog'
  | 'vendor-catalog';

export type SourceQueryStatus =
  | 'ok'
  | 'no-results'
  | 'policy-blocked'
  | 'timeout'
  | 'unavailable'
  | 'inconclusive'
  | 'not-consulted'
  | 'canceled';

export type DriverDiagnosticCode =
  | 'SOURCE_NOT_RUN'
  | 'SOURCE_TIMEOUT'
  | 'SOURCE_POLICY_BLOCKED'
  | 'SOURCE_UNAVAILABLE'
  | 'SOURCE_CANCELED'
  | 'MANUAL_PORTAL_ONLY'
  | 'OEM_REVISION_UNKNOWN'
  | 'OEM_REVISION_CONFIRMED'
  | 'NO_APPLICABLE_OFFER'
  | 'HARDWARE_ID_MISMATCH'
  | 'SUBSYSTEM_MISMATCH'
  | 'DRIVER_BRANCH_MISMATCH'
  | 'NAME_ONLY_REJECTED'
  | 'SUITE_VS_DRIVER_VERSION_SEPARATED'
  | 'GPU_AUDIO_DELEGATED'
  | 'INBOX_DRIVER'
  | 'STORAGE_BOOT_PROTECTED'
  | 'COMPATIBLE_MATCH'
  | 'PENDING_INF_VALIDATION'
  | 'PENDING_SIGNATURE_CHECK';

export interface SourceQueryResult {
  source: DriverDiscoverySourceId;
  label: string;
  status: SourceQueryStatus;
  consultedAt: number;
  durationMs?: number;
  scopeOrId?: string;
  candidateCount: number;
  detail: string;
  code?: DriverDiagnosticCode;
  fromCache?: boolean;
}

export interface RejectedCandidateSummary {
  source: DriverDiscoverySourceId;
  title: string;
  proposedVersion: string | null;
  reason: string;
  code?: DriverDiagnosticCode;
}

export type HardwareMatchKind =
  | 'exact-subsys'
  | 'exact-hw-id'
  | 'compatible-id'
  | 'name-only-rejected'
  | 'none';

export interface DriverCompatibilityAnalysis {
  consultedSources: SourceQueryResult[];
  matchedHardwareId: string | null;
  matchKind: HardwareMatchKind;
  isWindowsNativeDriver: boolean;
  decisionReason: string;
  missingEvidence: string | null;
  recommendedAction: string | null;
  rejectedCandidates: RejectedCandidateSummary[];
  /** Códigos estáveis de diagnóstico para rastreamento e análise de logs. */
  diagnosticCodes?: DriverDiagnosticCode[];
  /** Nota sobre separação entre versão de suíte (ex.: AMD Chipset) e driver individual (ex.: GPIO). */
  versionScopeNote?: string | null;
  /** Avaliação de assinatura/confiança é mantida separada da compatibilidade de hardware. */
  signatureTrustNote: string;
}

export type DriverOfferKind = 'device-driver' | 'config-app' | 'web-configurator' | 'firmware';

export type DriverOfferDelivery = 'assisted-inf' | 'assisted-exe' | 'manual-link' | 'web-link';

export type DriverSignatureTrustMode = 'vendor' | 'whql' | 'vendor-or-whql';
export type DriverAppliedTrustType = 'vendor' | 'whql' | 'rejected';

export type DriverPackageActionLabel = 'Instalar' | 'Atualizar' | 'Atualizado' | 'Consultar página oficial' | 'Abrir configurador oficial';

export interface DriverOffer {
  offerId: string;
  kind: DriverOfferKind;
  delivery: DriverOfferDelivery;
  actionLabel: DriverPackageActionLabel;
  title: string;
  sourceLabel: string;
  sourceUrl: string;
  downloadUrl: string | null;
  expectedPublisher: string | null;
  expectedSha256: string | null;
  /** Modo de confiança de assinatura aceito para esta oferta (padrão estrito: 'vendor'). */
  signatureTrustMode?: DriverSignatureTrustMode;
  installerArgs: string[];
  currentVersion: string | null;
  proposedVersion: string | null;
  requiresAdmin: boolean;
  requiresReboot: boolean;
  isNetworkDisruptive: boolean;
  selectable: boolean;
  ignored: boolean;
  compatibilityReason: string;
  /** Hardware ID usado na correspondência desta oferta. */
  matchedHardwareId?: string | null;
  /** Origem técnica da descoberta. */
  discoverySource?: DriverDiscoverySourceId;
  /** Quando o pacote INF exige revisão específica da placa-mãe ou hardware. */
  requiredBoardRevision?: string | null;
  supportedHardwareIds?: string[];
  supportedArch?: Array<'x64' | 'arm64'>;
  minWindowsBuild?: number;
}

export interface AmbiguousModelOption {
  modelId: string;
  label: string;
}

export interface ResolvedDriverDevice {
  deviceId: string;
  instanceId: string;
  tab: DriverAreaTab;
  category: MotherboardComponentCategory | 'peripheral';
  brand: string | null;
  displayName: string;
  hardwareIdSummary: string;
  busType: DeviceBusType;
  driverVersion: string | null;
  driverProvider: string | null;
  driverInfName: string | null;
  problemCode: number;
  status: DriverDeviceStatus;
  statusSummary: string;
  requiresModelConfirmation: boolean;
  confirmedModelId: string | null;
  ambiguousModelOptions: AmbiguousModelOption[];
  offers: DriverOffer[];
  /** Evidência detalhada de fontes consultadas, correspondência e motivo da decisão. */
  analysis?: DriverCompatibilityAnalysis;
}

export interface IgnoredDriverVersionRecord {
  deviceInstanceId: string;
  offerId: string;
  version: string;
  ignoredAt: number;
}

export interface PendingDriverRebootRecord {
  id: string;
  deviceInstanceId: string;
  deviceName: string;
  offerId: string;
  expectedVersion: string | null;
  previousVersion: string | null;
  previousInf: string | null;
  createdAt: number;
  status: 'pending' | 'verified' | 'mismatch';
  resolvedAt: number | null;
}

export interface DriversCenterScanReport {
  scannedAt: number;
  sessionId?: string;
  scanCompleteness?: 'complete' | 'partial' | 'canceled';
  totalDurationMs?: number;
  onlineDiscoveryExecuted: boolean;
  discoverySourcesSummary: SourceQueryResult[];
  platform: ComputerPlatformIdentity;
  peripherals: ResolvedDriverDevice[];
  motherboard: ResolvedDriverDevice[];
  pendingReboots: PendingDriverRebootRecord[];
  ignoredCount: number;
}

export type DriverQueueItemStatus =
  | 'queued'
  | 'downloading'
  | 'verifying'
  | 'backing-up'
  | 'installing'
  | 'installed'
  | 'kept-by-windows'
  | 'reboot-required'
  | 'failed'
  | 'inconclusive'
  | 'not-started'
  | 'manual-opened';

export interface DriverQueueItemState {
  deviceId: string;
  instanceId: string;
  deviceName: string;
  offerId: string;
  offerTitle: string;
  kind: DriverOfferKind;
  delivery: DriverOfferDelivery;
  previousVersion: string | null;
  previousInf: string | null;
  targetVersion: string | null;
  confirmedVersionAfter: string | null;
  backupExported: boolean;
  backupPath: string | null;
  backupDetail: string | null;
  /** Hash SHA-256 calculado na verificação e revalidado imediatamente antes da execução. */
  verifiedSha256?: string | null;
  /** Tipo de confiança efetivamente aplicado na verificação da assinatura (vendor | whql | rejected). */
  appliedTrustType?: DriverAppliedTrustType | null;
  status: DriverQueueItemStatus;
  progressPct: number | null;
  message: string | null;
  fallbackManualUrl: string | null;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface DriverQueueState {
  runId: string | null;
  running: boolean;
  stopAfterCurrent: boolean;
  startedAt: number | null;
  finishedAt: number | null;
  restorePointMessage: string | null;
  /** O ponto de restauração pedido falhou e nada foi baixado: falta decidir se continua sem ele. */
  awaitingRestorePointDecision: boolean;
  items: DriverQueueItemState[];
}

export interface DriverQueueStartRequest {
  selections: Array<{ deviceId: string; offerId: string }>;
  createRestorePoint: boolean;
  /** Decisão explícita do usuário depois de ver o motivo da falha. */
  continueIfRestorePointFails?: boolean;
  confirmed: true;
}

export interface DriverBackupRecord {
  backupId: string;
  runId: string;
  deviceId: string;
  instanceId: string;
  deviceName: string;
  infName: string;
  backupPath: string;
  createdAt: number;
  sizeBytes: number;
  /** True quando este é o único ponto de recuperação disponível para o dispositivo. */
  isOnlyRecoveryPoint: boolean;
  /** True quando este é o primeiro backup (driver Original) do dispositivo — preservado pela retenção. */
  isOriginal: boolean;
  /** True quando este é o backup mais recente do dispositivo — preservado pela retenção. */
  isLatest: boolean;
  /** True quando o backup veio de migração legada (%TEMP%) ou pasta sem metadados completos. */
  isLegacyMigrated?: boolean;
  /** True quando o papel de Original foi inferido por ausência de data confiável em backup legado. */
  originalInferred?: boolean;
  /** Nota explicativa da inferência de backup Original em backups legados sem data confiável. */
  originalInferenceNote?: string | null;
}

export interface DriverBackupMigrationResult {
  migratedCount: number;
  skippedExistingCount: number;
  errors: string[];
}
